"""Aplicação Flask principal do Caçador de Nichos do Rei."""

from __future__ import annotations

import json
import os
from typing import Any

from dotenv import load_dotenv
from flask import Flask, Request, jsonify, render_template, request
from googleapiclient.errors import HttpError

try:
    from api.youtube_service import (
        analyze_channel,
        analyze_title_patterns,
        get_video_transcript,
        search_viral_videos,
    )
except ImportError:
    from youtube_service import (
        analyze_channel,
        analyze_title_patterns,
        get_video_transcript,
        search_viral_videos,
    )

load_dotenv()

app = Flask(
    __name__,
    template_folder="../templates",
    static_folder="../static",
    static_url_path="/static",
)


class MissingApiKeyError(Exception):
    """Exceção lançada quando nenhuma chave da YouTube Data API v3 está configurada."""


def resolve_api_key(req: Request) -> str:
    """Resolve a chave da API priorizando o cabeçalho X-YouTube-Api-Key sobre o .env."""
    header_key = (req.headers.get("X-YouTube-Api-Key") or "").strip()
    if header_key:
        return header_key

    env_key = (os.getenv("YOUTUBE_API_KEY") or "").strip()
    if env_key:
        return env_key

    raise MissingApiKeyError(
        "Chave da YouTube Data API v3 não configurada. "
        "Informe sua chave nas configurações ou defina YOUTUBE_API_KEY no servidor."
    )


def _sort_videos(videos: list[dict[str, Any]], sort_by: str) -> list[dict[str, Any]]:
    """Ordena a lista de vídeos conforme o critério selecionado."""
    if sort_by == "views":
        return sorted(videos, key=lambda v: v.get("views", 0), reverse=True)
    if sort_by == "recent":
        return sorted(videos, key=lambda v: v.get("hoursAgo", float("inf")))
    if sort_by == "ratio":
        return sorted(videos, key=lambda v: v.get("viewsToSubsRatio", 0), reverse=True)
    return sorted(videos, key=lambda v: v.get("viralScore", 0), reverse=True)


@app.errorhandler(MissingApiKeyError)
def handle_missing_api_key(error: MissingApiKeyError):
    return jsonify({"status": "error", "message": str(error)}), 401


@app.errorhandler(ValueError)
def handle_value_error(error: ValueError):
    return jsonify({"status": "error", "message": str(error)}), 400


@app.errorhandler(HttpError)
def handle_google_http_error(error: HttpError):
    status_code = getattr(error.resp, "status", 500)
    reason = ""
    try:
        payload = json.loads(error.content.decode("utf-8"))
        errors = payload.get("error", {}).get("errors", [])
        if errors:
            reason = errors[0].get("reason", "")
    except Exception:
        reason = ""

    if reason == "quotaExceeded" or status_code == 429:
        return (
            jsonify(
                {
                    "status": "error",
                    "message": (
                        "A cota diária gratuita de 10.000 unidades da YouTube Data API v3 "
                        "foi atingida. Tente novamente após a renovação da cota ou utilize outra chave."
                    ),
                }
            ),
            429,
        )

    if reason == "keyInvalid" or (status_code in (400, 403) and "key" in reason.lower()):
        return (
            jsonify(
                {
                    "status": "error",
                    "message": "Chave da YouTube Data API v3 inválida. Verifique sua chave e tente novamente.",
                }
            ),
            403 if status_code == 403 else 400,
        )

    return (
        jsonify(
            {
                "status": "error",
                "message": "Erro ao consultar a YouTube Data API v3. Verifique os parâmetros e tente novamente.",
            }
        ),
        status_code if 400 <= status_code < 600 else 502,
    )


@app.errorhandler(Exception)
def handle_unexpected_error(_error: Exception):
    return (
        jsonify(
            {
                "status": "error",
                "message": "Ocorreu um erro interno inesperado ao processar sua solicitação.",
            }
        ),
        500,
    )


@app.route("/", methods=["GET"])
def index():
    return render_template("index.html")


@app.route("/api/status", methods=["GET"])
def api_status():
    server_key = (os.getenv("YOUTUBE_API_KEY") or "").strip()
    return jsonify({"status": "ok", "serverKeyConfigured": bool(server_key)})


@app.route("/api/search", methods=["GET"])
def api_search():
    query = (request.args.get("q") or "").strip()
    if not query:
        return jsonify({"status": "error", "message": "O parâmetro 'q' é obrigatório."}), 400

    api_key = resolve_api_key(request)

    try:
        days = int(request.args.get("days", 7))
    except ValueError:
        days = 7

    lang = (request.args.get("lang") or "").strip() or None
    region = (request.args.get("region") or "").strip() or None
    sort_by = (request.args.get("sort") or "score").strip().lower()

    videos = search_viral_videos(
        api_key=api_key,
        query=query,
        days=days,
        lang=lang,
        region=region,
    )
    videos = _sort_videos(videos, sort_by)
    title_patterns = analyze_title_patterns(videos)

    total_videos = len(videos)
    max_score = max((v.get("viralScore", 0) for v in videos), default=0)
    outliers_count = sum(1 for v in videos if v.get("isSmallChannelOutlier"))
    avg_views = int(round(sum(v.get("views", 0) for v in videos) / total_videos)) if total_videos else 0

    return jsonify(
        {
            "status": "ok",
            "summary": {
                "totalVideos": total_videos,
                "maxScore": max_score,
                "outliersCount": outliers_count,
                "avgViews": avg_views,
            },
            "titlePatterns": title_patterns,
            "videos": videos,
        }
    )


@app.route("/api/channel", methods=["GET"])
def api_channel():
    channel_query = (request.args.get("query") or "").strip()
    if not channel_query:
        return jsonify({"status": "error", "message": "O parâmetro 'query' é obrigatório."}), 400

    api_key = resolve_api_key(request)

    try:
        days = int(request.args.get("days", 30))
    except ValueError:
        days = 30

    data = analyze_channel(api_key=api_key, channel_query=channel_query, days=days)
    return jsonify({"status": "ok", "channel": data["channel"], "videos": data["videos"]})


@app.route("/api/transcript", methods=["GET"])
def api_transcript():
    video_id = (request.args.get("videoId") or "").strip()
    if not video_id:
        return jsonify({"status": "error", "message": "O parâmetro 'videoId' é obrigatório."}), 400

    lang = (request.args.get("lang") or "pt").strip() or "pt"
    result = get_video_transcript(video_id=video_id, lang=lang)

    return jsonify(
        {
            "status": "ok",
            "videoId": result["videoId"],
            "language": result["language"],
            "wordCount": result["wordCount"],
            "readingTimeMinutes": result["readingTimeMinutes"],
            "transcript": result["transcript"],
        }
    )


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000)

