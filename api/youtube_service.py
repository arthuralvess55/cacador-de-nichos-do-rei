"""Motor de dados e algoritmos do Caçador de Nichos do Rei."""

from __future__ import annotations

import math
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import isodate
from googleapiclient.discovery import build
from youtube_transcript_api import (
    NoTranscriptFound,
    TranscriptsDisabled,
    YouTubeTranscriptApi,
)

STOPWORDS = {
    # Português
    "a", "ao", "aos", "as", "com", "como", "da", "das", "de", "do", "dos",
    "e", "em", "entre", "era", "essa", "esse", "esta", "este", "eu", "foi",
    "isso", "isto", "já", "mas", "mais", "me", "meu", "minha", "muito", "na",
    "nas", "não", "nem", "no", "nos", "nós", "o", "os", "ou", "para", "pela",
    "pelas", "pelo", "pelos", "por", "porque", "qual", "quando", "que", "quem",
    "se", "sem", "ser", "seu", "sua", "são", "só", "também", "te", "tem",
    "tudo", "um", "uma", "umas", "uns", "vai", "você", "vocês",
    # Inglês
    "a", "about", "all", "am", "an", "and", "are", "as", "at", "be", "because",
    "been", "but", "by", "can", "do", "does", "for", "from", "get", "had",
    "has", "have", "he", "her", "here", "his", "how", "i", "if", "in", "into",
    "is", "it", "its", "just", "like", "me", "more", "my", "no", "not", "now",
    "of", "on", "one", "or", "our", "out", "so", "some", "that", "the",
    "their", "them", "then", "there", "these", "they", "this", "to", "up",
    "us", "was", "we", "were", "what", "when", "where", "which", "who", "why",
    "will", "with", "you", "your",
    # Espanhol
    "al", "algo", "con", "como", "de", "del", "el", "ella", "ellas", "ellos",
    "en", "entre", "era", "es", "esa", "ese", "esta", "este", "esto", "fue",
    "ha", "hay", "la", "las", "le", "les", "lo", "los", "mas", "más", "me",
    "mi", "muy", "no", "nos", "o", "para", "pero", "por", "porque", "que",
    "qué", "quien", "se", "sin", "sobre", "su", "sus", "también", "te",
    "tiene", "todo", "tu", "un", "una", "uno", "unos", "y", "ya", "yo",
}


def get_youtube_client(api_key: str):
    """Instancia o cliente oficial da YouTube Data API v3."""
    if not api_key or not api_key.strip():
        raise ValueError("Chave da API do YouTube não informada.")
    return build("youtube", "v3", developerKey=api_key.strip(), cache_discovery=False)


def _format_duration(total_seconds: int) -> str:
    """Formata segundos em MM:SS ou HH:MM:SS."""
    hours, remainder = divmod(max(0, int(total_seconds)), 3600)
    minutes, seconds = divmod(remainder, 60)
    if hours > 0:
        return f"{hours:02d}:{minutes:02d}:{seconds:02d}"
    return f"{minutes:02d}:{seconds:02d}"


def _parse_published_hours_ago(published_at: str) -> float:
    """Calcula horas exatas desde publishedAt (mínimo 1.0)."""
    dt = datetime.fromisoformat(published_at.replace("Z", "+00:00"))
    now = datetime.now(timezone.utc)
    hours = (now - dt).total_seconds() / 3600.0
    return round(max(1.0, hours), 1)


def _calculate_viral_metrics(
    views: int,
    likes: int,
    comments: int,
    subscribers: int,
    hours_ago: float,
) -> dict[str, Any]:
    """Calcula métricas de viralidade, outlier de canal pequeno e Viral Score (0-100)."""
    effective_subs = max(100, subscribers)
    views_to_subs_ratio = round(views / effective_subs, 2)
    views_per_hour = round(views / max(1.0, hours_ago), 1)
    engagement_rate = round(((likes + comments) / max(views, 1)) * 100, 2)
    is_small_channel_outlier = subscribers < 50000 and views_to_subs_ratio >= 2.0

    # 1) Multiplicador views/inscritos (peso 45%): escala logarítmica onde 10x+ = 100%
    ratio_norm = min(1.0, math.log1p(views_to_subs_ratio) / math.log1p(10.0))

    # 2) Velocidade views/hora (peso 35%): escala logarítmica normalizada (5.000+/h = 100%)
    velocity_norm = min(1.0, math.log1p(views_per_hour) / math.log1p(5000.0))

    # 3) Taxa de engajamento (peso 20%): 8%+ = 100%
    engagement_norm = min(1.0, engagement_rate / 8.0)

    base_score = (ratio_norm * 45.0) + (velocity_norm * 35.0) + (engagement_norm * 20.0)
    if is_small_channel_outlier:
        base_score += 8.0

    viral_score = int(round(min(100.0, max(0.0, base_score))))

    return {
        "viewsToSubsRatio": views_to_subs_ratio,
        "viewsPerHour": views_per_hour,
        "engagementRate": engagement_rate,
        "isSmallChannelOutlier": is_small_channel_outlier,
        "viralScore": viral_score,
    }


def _enrich_and_score_videos(
    youtube: Any,
    video_ids: list[str],
) -> list[dict[str, Any]]:
    """Busca detalhes de vídeos e canais em lote, aplica filtro anti-Shorts e calcula scores."""
    unique_video_ids = list(dict.fromkeys(video_ids))
    if not unique_video_ids:
        return []

    videos_response = (
        youtube.videos()
        .list(
            part="snippet,statistics,contentDetails",
            id=",".join(unique_video_ids[:50]),
        )
        .execute()
    )
    raw_videos = videos_response.get("items", [])

    filtered_videos: list[dict[str, Any]] = []
    channel_ids: list[str] = []

    for item in raw_videos:
        snippet = item.get("snippet", {})
        content_details = item.get("contentDetails", {})
        title = snippet.get("title", "")
        description = snippet.get("description", "")

        # Bloqueio Anti-Shorts (Camada 2): duração <= 65s ou #shorts no título/descrição
        duration_iso = content_details.get("duration", "PT0S")
        try:
            duration_seconds = int(isodate.parse_duration(duration_iso).total_seconds())
        except Exception:
            duration_seconds = 0

        if duration_seconds <= 65:
            continue
        if "#shorts" in title.lower() or "#shorts" in description.lower():
            continue

        filtered_videos.append((item, duration_seconds))
        channel_id = snippet.get("channelId")
        if channel_id:
            channel_ids.append(channel_id)

    if not filtered_videos:
        return []

    # Enriquecimento de canais em lote (1 única chamada)
    unique_channel_ids = list(dict.fromkeys(channel_ids))
    channels_map: dict[str, int] = {}
    if unique_channel_ids:
        channels_response = (
            youtube.channels()
            .list(part="statistics,snippet", id=",".join(unique_channel_ids[:50]))
            .execute()
        )
        for ch in channels_response.get("items", []):
            stats = ch.get("statistics", {})
            hidden = stats.get("hiddenSubscriberCount", False)
            subs = int(stats.get("subscriberCount", 0) or 0)
            channels_map[ch["id"]] = 100 if (hidden or subs <= 0) else subs

    results: list[dict[str, Any]] = []
    for item, duration_seconds in filtered_videos:
        video_id = item["id"]
        snippet = item.get("snippet", {})
        stats = item.get("statistics", {})

        channel_id = snippet.get("channelId", "")
        subscribers = channels_map.get(channel_id, 100)
        views = int(stats.get("viewCount", 0) or 0)
        likes = int(stats.get("likeCount", 0) or 0)
        comments = int(stats.get("commentCount", 0) or 0)
        published_at = snippet.get("publishedAt", datetime.now(timezone.utc).isoformat())
        hours_ago = _parse_published_hours_ago(published_at)

        metrics = _calculate_viral_metrics(
            views=views,
            likes=likes,
            comments=comments,
            subscribers=subscribers,
            hours_ago=hours_ago,
        )

        thumbnails = snippet.get("thumbnails", {})
        thumbnail_url = (
            thumbnails.get("high", {}).get("url")
            or thumbnails.get("medium", {}).get("url")
            or thumbnails.get("default", {}).get("url")
            or ""
        )

        results.append(
            {
                "videoId": video_id,
                "title": snippet.get("title", ""),
                "url": f"https://www.youtube.com/watch?v={video_id}",
                "thumbnail": thumbnail_url,
                "publishedAt": published_at,
                "hoursAgo": hours_ago,
                "durationSeconds": duration_seconds,
                "durationFormatted": _format_duration(duration_seconds),
                "channelId": channel_id,
                "channelTitle": snippet.get("channelTitle", ""),
                "subscribers": subscribers,
                "views": views,
                "likes": likes,
                "comments": comments,
                **metrics,
            }
        )

    results.sort(key=lambda v: v["viralScore"], reverse=True)
    return results


def search_viral_videos(
    api_key: str,
    query: str,
    days: int = 7,
    lang: str | None = None,
    region: str | None = None,
) -> list[dict[str, Any]]:
    """Busca vídeos longos virais para um nicho/termo dentro da janela de dias."""
    youtube = get_youtube_client(api_key)
    published_after = (
        datetime.now(timezone.utc) - timedelta(days=int(days))
    ).strftime("%Y-%m-%dT%H:%M:%SZ")

    search_params: dict[str, Any] = {
        "part": "id",
        "q": query,
        "type": "video",
        "order": "relevance",
        "maxResults": 35,
        "publishedAfter": published_after,
        "videoDuration": "medium",
    }
    if lang:
        search_params["relevanceLanguage"] = lang
    if region:
        search_params["regionCode"] = region

    search_response = youtube.search().list(**search_params).execute()
    video_ids = [
        item["id"]["videoId"]
        for item in search_response.get("items", [])
        if item.get("id", {}).get("videoId")
    ]

    return _enrich_and_score_videos(youtube, video_ids)


def analyze_title_patterns(videos: list[dict[str, Any]]) -> dict[str, Any]:
    """Analisa padrões léxicos e estruturais dos títulos ponderados pelo Viral Score."""
    if not videos:
        return {
            "totalVideos": 0,
            "avgTitleLength": 0,
            "pctWithNumbers": 0.0,
            "pctWithQuestions": 0.0,
            "pctWithComparisons": 0.0,
            "pctWithBrackets": 0.0,
            "topKeywords": [],
            "topBigrams": [],
        }

    total = len(videos)
    total_chars = 0
    with_numbers = 0
    with_questions = 0
    with_comparisons = 0
    with_brackets = 0

    keyword_weights: Counter[str] = Counter()
    bigram_weights: Counter[str] = Counter()

    for video in videos:
        title = video.get("title", "")
        weight = max(1, int(video.get("viralScore", 1)))
        total_chars += len(title)

        if re.search(r"\d+", title):
            with_numbers += 1
        if "?" in title:
            with_questions += 1
        if re.search(r"\b(vs\.?|contra)\b", title, re.IGNORECASE):
            with_comparisons += 1
        if re.search(r"(\[.*?\]|\(.*?\))", title):
            with_brackets += 1

        tokens = re.findall(r"[a-zA-ZÀ-ÿ0-9]+", title.lower())
        clean_tokens = [
            tok for tok in tokens if len(tok) > 2 and tok not in STOPWORDS and not tok.isdigit()
        ]

        for tok in clean_tokens:
            keyword_weights[tok] += weight

        for i in range(len(clean_tokens) - 1):
            bigram = f"{clean_tokens[i]} {clean_tokens[i + 1]}"
            bigram_weights[bigram] += weight

    return {
        "totalVideos": total,
        "avgTitleLength": round(total_chars / total, 1),
        "pctWithNumbers": round((with_numbers / total) * 100, 1),
        "pctWithQuestions": round((with_questions / total) * 100, 1),
        "pctWithComparisons": round((with_comparisons / total) * 100, 1),
        "pctWithBrackets": round((with_brackets / total) * 100, 1),
        "topKeywords": [
            {"term": term, "score": score}
            for term, score in keyword_weights.most_common(8)
        ],
        "topBigrams": [
            {"term": term, "score": score}
            for term, score in bigram_weights.most_common(5)
        ],
    }


def _resolve_channel_id(youtube: Any, channel_query: str) -> dict[str, Any]:
    """Resolve URL, @handle ou UC... para os dados básicos do canal."""
    raw = channel_query.strip()
    if raw.startswith("http://") or raw.startswith("https://"):
        parsed = urlparse(raw)
        path_parts = [p for p in parsed.path.split("/") if p]
        if path_parts:
            if path_parts[0].startswith("@"):
                raw = path_parts[0]
            elif path_parts[0] == "channel" and len(path_parts) > 1:
                raw = path_parts[1]
            else:
                raw = path_parts[-1]

    if raw.startswith("@"):
        resp = youtube.channels().list(part="id,snippet,statistics", forHandle=raw).execute()
        items = resp.get("items", [])
        if items:
            return items[0]

    if raw.startswith("UC") and len(raw) >= 20:
        resp = youtube.channels().list(part="id,snippet,statistics", id=raw).execute()
        items = resp.get("items", [])
        if items:
            return items[0]

    search_resp = (
        youtube.search()
        .list(part="id", q=raw, type="channel", maxResults=1)
        .execute()
    )
    search_items = search_resp.get("items", [])
    if not search_items:
        raise ValueError(f"Canal não encontrado para: {channel_query}")

    channel_id = search_items[0]["id"]["channelId"]
    resp = youtube.channels().list(part="id,snippet,statistics", id=channel_id).execute()
    items = resp.get("items", [])
    if not items:
        raise ValueError(f"Não foi possível obter detalhes do canal: {channel_id}")
    return items[0]


def analyze_channel(
    api_key: str,
    channel_query: str,
    days: int = 30,
) -> dict[str, Any]:
    """Analisa vídeos recentes de um canal concorrente dentro da janela de dias."""
    youtube = get_youtube_client(api_key)
    channel_item = _resolve_channel_id(youtube, channel_query)
    channel_id = channel_item["id"]
    snippet = channel_item.get("snippet", {})
    stats = channel_item.get("statistics", {})

    published_after = (
        datetime.now(timezone.utc) - timedelta(days=int(days))
    ).strftime("%Y-%m-%dT%H:%M:%SZ")

    search_resp = (
        youtube.search()
        .list(
            part="id",
            channelId=channel_id,
            type="video",
            order="date",
            maxResults=35,
            publishedAfter=published_after,
        )
        .execute()
    )
    video_ids = [
        item["id"]["videoId"]
        for item in search_resp.get("items", [])
        if item.get("id", {}).get("videoId")
    ]

    videos = _enrich_and_score_videos(youtube, video_ids)

    return {
        "channel": {
            "channelId": channel_id,
            "title": snippet.get("title", ""),
            "description": snippet.get("description", ""),
            "thumbnail": snippet.get("thumbnails", {}).get("default", {}).get("url", ""),
            "subscribers": int(stats.get("subscriberCount", 0) or 0),
            "totalViews": int(stats.get("viewCount", 0) or 0),
            "videoCount": int(stats.get("videoCount", 0) or 0),
        },
        "videos": videos,
    }


def get_video_transcript(video_id: str, lang: str | None = None) -> dict[str, Any]:
    """Extrai a transcrição do vídeo sem gastar cota da YouTube Data API v3."""
    preferred_langs = []
    if lang:
        preferred_langs.append(lang)
    for fallback in ("pt", "pt-BR", "en"):
        if fallback not in preferred_langs:
            preferred_langs.append(fallback)

    try:
        transcript_list = YouTubeTranscriptApi.list_transcripts(video_id)
        transcript_obj = None

        try:
            transcript_obj = transcript_list.find_transcript(preferred_langs)
        except NoTranscriptFound:
            available = list(transcript_list)
            if not available:
                raise NoTranscriptFound(video_id, preferred_langs, {})
            transcript_obj = available[0]

        segments = transcript_obj.fetch()
    except TranscriptsDisabled as exc:
        raise ValueError("As legendas estão desativadas para este vídeo.") from exc
    except NoTranscriptFound as exc:
        raise ValueError("Nenhuma transcrição encontrada para este vídeo.") from exc
    except Exception as exc:
        raise ValueError(f"Erro ao obter transcrição: {exc}") from exc

    # Organiza em parágrafos legíveis a cada ~5 trechos
    paragraphs: list[str] = []
    buffer: list[str] = []
    for idx, seg in enumerate(segments, start=1):
        text = seg.get("text", "").replace("\n", " ").strip()
        if text:
            buffer.append(text)
        if idx % 5 == 0 and buffer:
            paragraphs.append(" ".join(buffer))
            buffer = []
    if buffer:
        paragraphs.append(" ".join(buffer))

    full_text = "\n\n".join(paragraphs)
    word_count = len(full_text.split())
    reading_time_minutes = max(1, round(word_count / 180)) if word_count > 0 else 0

    return {
        "videoId": video_id,
        "language": transcript_obj.language_code,
        "isGenerated": transcript_obj.is_generated,
        "text": full_text,
        "wordCount": word_count,
        "readingTimeMinutes": reading_time_minutes,
    }
