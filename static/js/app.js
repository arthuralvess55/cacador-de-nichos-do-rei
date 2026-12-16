(() => {
    "use strict";

    const KEYS = {
        API_KEY: "cnr_api_key",
        SAVED_VIDEOS: "cnr_saved_videos",
        FOLLOWED_CHANNELS: "cnr_followed_channels",
        FAVORITE_NICHES: "cnr_favorite_niches",
        SEARCH_HISTORY: "cnr_search_history",
    };

    const DEFAULT_NICHES = [
        "Inteligência Artificial",
        "Finanças",
        "Histórias de Terror",
        "Produtividade",
    ];

    let currentVideos = [];
    let currentLang = "pt";
    let serverKeyConfigured = false;

    // Utilitários de Segurança e Formatação
    function escapeHTML(str) {
        if (str === null || str === undefined) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function formatNumber(num) {
        return Number(num || 0).toLocaleString("pt-BR");
    }

    function showToast(message, type = "info") {
        const container = document.getElementById("toast-container");
        const toast = document.createElement("div");
        toast.className = `toast ${type === "success" ? "toast-success" : ""}`;
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => {
            toast.remove();
        }, 3800);
    }

    // Gerenciamento de LocalStorage
    function readJSON(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            return JSON.parse(raw);
        } catch {
            return fallback;
        }
    }

    function writeJSON(key, value) {
        localStorage.setItem(key, JSON.stringify(value));
    }

    function initFavoriteNiches() {
        const existing = readJSON(KEYS.FAVORITE_NICHES, null);
        if (!Array.isArray(existing) || existing.length === 0) {
            writeJSON(KEYS.FAVORITE_NICHES, DEFAULT_NICHES);
        }
    }

    // Wrapper Fetch com X-YouTube-Api-Key
    async function apiFetch(url) {
        const headers = {};
        const userKey = (localStorage.getItem(KEYS.API_KEY) || "").trim();
        if (userKey) {
            headers["X-YouTube-Api-Key"] = userKey;
        }
        const response = await fetch(url, { headers });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.status === "error") {
            throw new Error(data.message || `Erro HTTP ${response.status}`);
        }
        return data;
    }

    // Status da API
    async function refreshApiStatus() {
        const badge = document.getElementById("api-status-badge");
        const text = document.getElementById("api-status-text");
        const localKey = (localStorage.getItem(KEYS.API_KEY) || "").trim();

        try {
            const data = await apiFetch("/api/status");
            serverKeyConfigured = Boolean(data.serverKeyConfigured);
        } catch {
            serverKeyConfigured = false;
        }

        if (localKey || serverKeyConfigured) {
            badge.classList.remove("status-warning");
            badge.classList.add("status-ok");
            text.textContent = localKey ? "API Conectada (Chave Local)" : "API Conectada (Servidor)";
        } else {
            badge.classList.remove("status-ok");
            badge.classList.add("status-warning");
            text.textContent = "Configurar Chave API";
        }
    }

    // Navegação SPA
    function switchTab(tabName) {
        document.querySelectorAll(".nav-tab").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.tab === tabName);
        });
        document.querySelectorAll(".view-section").forEach((sec) => {
            sec.classList.toggle("active", sec.id === `view-${tabName}`);
        });
    }

    // Chips de Nichos Favoritos
    function renderFavoriteChips() {
        const list = document.getElementById("favorite-chips-list");
        list.innerHTML = "";
        const niches = readJSON(KEYS.FAVORITE_NICHES, DEFAULT_NICHES);

        niches.forEach((niche) => {
            const chip = document.createElement("div");
            chip.className = "chip";

            const label = document.createElement("span");
            label.textContent = niche;
            label.addEventListener("click", () => {
                document.getElementById("search-input").value = niche;
                runSearch(niche);
            });

            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.className = "chip-remove";
            removeBtn.textContent = "×";
            removeBtn.title = "Remover atalho";
            removeBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                const updated = readJSON(KEYS.FAVORITE_NICHES, []).filter((item) => item !== niche);
                writeJSON(KEYS.FAVORITE_NICHES, updated);
                renderFavoriteChips();
            });

            chip.appendChild(label);
            chip.appendChild(removeBtn);
            list.appendChild(chip);
        });
    }

    // Criação Segura de Card de Vídeo (DOM API)
    function createVideoCard(video) {
        const savedList = readJSON(KEYS.SAVED_VIDEOS, []);
        const isSaved = savedList.some((v) => v.videoId === video.videoId);

        const card = document.createElement("article");
        card.className = "video-card card";

        // Thumbnail
        const thumbWrapper = document.createElement("div");
        thumbWrapper.className = "thumb-wrapper";

        const img = document.createElement("img");
        img.src = video.thumbnail || "";
        img.alt = video.title || "Thumbnail";
        img.loading = "lazy";
        thumbWrapper.appendChild(img);

        const scoreBadge = document.createElement("span");
        const score = Number(video.viralScore || 0);
        scoreBadge.className = `score-badge ${
            score >= 80 ? "score-gold" : score >= 50 ? "score-red" : "score-gray"
        }`;
        scoreBadge.textContent = `Viral Score ${score}`;
        thumbWrapper.appendChild(scoreBadge);

        if (video.isSmallChannelOutlier) {
            const outlierBadge = document.createElement("span");
            outlierBadge.className = "outlier-badge";
            outlierBadge.textContent = "Outlier • Canal Pequeno";
            thumbWrapper.appendChild(outlierBadge);
        }

        const durationBadge = document.createElement("span");
        durationBadge.className = "duration-badge";
        durationBadge.textContent = video.durationFormatted || "00:00";
        thumbWrapper.appendChild(durationBadge);

        card.appendChild(thumbWrapper);

        // Corpo
        const body = document.createElement("div");
        body.className = "video-body";

        const titleLink = document.createElement("a");
        titleLink.className = "video-title";
        titleLink.href = video.url || "#";
        titleLink.target = "_blank";
        titleLink.rel = "noopener noreferrer";
        titleLink.textContent = video.title || "";
        body.appendChild(titleLink);

        const channelMeta = document.createElement("div");
        channelMeta.className = "channel-meta";
        channelMeta.textContent = `${video.channelTitle || "Canal"} • ${formatNumber(video.subscribers)} inscritos`;
        body.appendChild(channelMeta);

        const metrics = document.createElement("div");
        metrics.className = "metrics-grid";

        const metricItems = [
            ["Views", formatNumber(video.views)],
            ["Likes", formatNumber(video.likes)],
            ["Comentários", formatNumber(video.comments)],
            ["Views/Hora", `${formatNumber(video.viewsPerHour)}/h`],
            ["Multiplicador", `${video.viewsToSubsRatio}x inscritos`],
            ["Engajamento", `${video.engagementRate}%`],
        ];

        metricItems.forEach(([label, val]) => {
            const item = document.createElement("div");
            const strong = document.createElement("strong");
            strong.textContent = val;
            item.append(`${label}: `, strong);
            metrics.appendChild(item);
        });
        body.appendChild(metrics);

        // Ações
        const actions = document.createElement("div");
        actions.className = "video-actions";

        const transcriptBtn = document.createElement("button");
        transcriptBtn.type = "button";
        transcriptBtn.className = "btn btn-secondary btn-sm";
        transcriptBtn.textContent = "Extrair Transcrição";
        transcriptBtn.addEventListener("click", () => openTranscriptModal(video));

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = `btn btn-sm ${isSaved ? "btn-primary" : "btn-ghost"}`;
        saveBtn.textContent = isSaved ? "Salvo ✓" : "Salvar Oportunidade";
        saveBtn.addEventListener("click", () => {
            toggleSaveOpportunity(video);
            const nowSaved = readJSON(KEYS.SAVED_VIDEOS, []).some((v) => v.videoId === video.videoId);
            saveBtn.className = `btn btn-sm ${nowSaved ? "btn-primary" : "btn-ghost"}`;
            saveBtn.textContent = nowSaved ? "Salvo ✓" : "Salvar Oportunidade";
        });

        actions.appendChild(transcriptBtn);
        actions.appendChild(saveBtn);
        body.appendChild(actions);

        card.appendChild(body);
        return card;
    }

    // Renderização do Painel Analytics
    function renderAnalytics(summary, patterns) {
        const panel = document.getElementById("analytics-panel");
        if (!summary || summary.totalVideos === 0) {
            panel.classList.add("hidden");
            return;
        }
        panel.classList.remove("hidden");

        document.getElementById("kpi-total-videos").textContent = formatNumber(summary.totalVideos);
        document.getElementById("kpi-max-score").textContent = summary.maxScore;
        document.getElementById("kpi-outliers").textContent = formatNumber(summary.outliersCount);
        document.getElementById("kpi-avg-views").textContent = formatNumber(summary.avgViews);

        document.getElementById("pat-numbers").textContent = `${patterns.pctWithNumbers || 0}%`;
        document.getElementById("pat-questions").textContent = `${patterns.pctWithQuestions || 0}%`;
        document.getElementById("pat-comparisons").textContent = `${patterns.pctWithComparisons || 0}%`;
        document.getElementById("pat-length").textContent = `${patterns.avgTitleLength || 0} chars`;

        const tagsCloud = document.getElementById("pat-tags");
        tagsCloud.innerHTML = "";
        const combined = [...(patterns.topKeywords || []), ...(patterns.topBigrams || [])];
        combined.forEach((item) => {
            const tag = document.createElement("span");
            tag.className = "pattern-tag";
            tag.textContent = item.term;
            tagsCloud.appendChild(tag);
        });
    }

    function sortVideosLocally(videos, sortBy) {
        const copy = [...videos];
        if (sortBy === "views") {
            return copy.sort((a, b) => (b.views || 0) - (a.views || 0));
        }
        if (sortBy === "recent") {
            return copy.sort((a, b) => (a.hoursAgo || 999999) - (b.hoursAgo || 999999));
        }
        if (sortBy === "ratio") {
            return copy.sort((a, b) => (b.viewsToSubsRatio || 0) - (a.viewsToSubsRatio || 0));
        }
        return copy.sort((a, b) => (b.viralScore || 0) - (a.viralScore || 0));
    }

    function renderVideosGrid(containerId, videos) {
        const grid = document.getElementById(containerId);
        grid.innerHTML = "";
        videos.forEach((video) => {
            grid.appendChild(createVideoCard(video));
        });
    }

    // Verificação de Chave API antes de consumir cota
    function ensureApiKeyAvailable() {
        const localKey = (localStorage.getItem(KEYS.API_KEY) || "").trim();
        if (!localKey && !serverKeyConfigured) {
            showToast("Configure sua própria YouTube Data API v3 Key para continuar.");
            switchTab("history");
            const input = document.getElementById("api-key-input");
            if (input) input.focus();
            return false;
        }
        return true;
    }

    // Busca Principal
    async function runSearch(query) {
        const cleanQuery = (query || "").trim();
        if (!cleanQuery) return;
        if (!ensureApiKeyAvailable()) return;

        const days = document.getElementById("filter-days").value;
        const regionLang = document.getElementById("filter-region-lang").value.split("|");
        const region = regionLang[0] || "";
        const lang = regionLang[1] || "";
        const sort = document.getElementById("filter-sort").value;
        currentLang = lang || "pt";

        const skeleton = document.getElementById("explorer-skeleton");
        const empty = document.getElementById("explorer-empty");
        const grid = document.getElementById("videos-grid");

        empty.classList.add("hidden");
        grid.innerHTML = "";
        skeleton.classList.remove("hidden");

        try {
            const params = new URLSearchParams({ q: cleanQuery, days, lang, region, sort });
            const data = await apiFetch(`/api/search?${params.toString()}`);

            currentVideos = data.videos || [];
            renderAnalytics(data.summary, data.titlePatterns);
            renderVideosGrid("videos-grid", currentVideos);

            if (currentVideos.length === 0) {
                empty.classList.remove("hidden");
                showToast("Nenhum vídeo longo encontrado para estes filtros.");
            }

            saveSearchHistory({
                query: cleanQuery,
                days,
                region,
                lang,
                totalVideos: currentVideos.length,
                timestamp: new Date().toISOString(),
            });
        } catch (err) {
            showToast(err.message);
            empty.classList.remove("hidden");
        } finally {
            skeleton.classList.add("hidden");
        }
    }

    // Histórico de Pesquisas (até 15)
    function saveSearchHistory(entry) {
        const history = readJSON(KEYS.SEARCH_HISTORY, []).filter(
            (item) => item.query.toLowerCase() !== entry.query.toLowerCase()
        );
        history.unshift(entry);
        writeJSON(KEYS.SEARCH_HISTORY, history.slice(0, 15));
        renderSearchHistory();
    }

    function renderSearchHistory() {
        const list = document.getElementById("search-history-list");
        list.innerHTML = "";
        const history = readJSON(KEYS.SEARCH_HISTORY, []);

        if (history.length === 0) {
            const p = document.createElement("p");
            p.className = "section-desc";
            p.textContent = "Nenhuma pesquisa realizada ainda.";
            list.appendChild(p);
            return;
        }

        history.forEach((item) => {
            const row = document.createElement("div");
            row.className = "history-item";

            const info = document.createElement("div");
            const title = document.createElement("strong");
            title.textContent = item.query;
            const meta = document.createElement("div");
            meta.className = "channel-meta";
            meta.textContent = `${item.days}d • ${item.totalVideos} vídeos • ${new Date(item.timestamp).toLocaleString("pt-BR")}`;
            info.appendChild(title);
            info.appendChild(meta);

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "btn btn-secondary btn-sm";
            btn.textContent = "Pesquisar Novamente";
            btn.addEventListener("click", () => {
                switchTab("explorer");
                document.getElementById("search-input").value = item.query;
                runSearch(item.query);
            });

            row.appendChild(info);
            row.appendChild(btn);
            list.appendChild(row);
        });
    }

    // Modal de Transcrição
    async function openTranscriptModal(video) {
        const modal = document.getElementById("transcript-modal");
        const titleEl = document.getElementById("modal-video-title");
        const langEl = document.getElementById("modal-lang-badge");
        const wordsEl = document.getElementById("modal-words-badge");
        const timeEl = document.getElementById("modal-time-badge");
        const loadingEl = document.getElementById("modal-loading");
        const textarea = document.getElementById("modal-transcript-text");

        titleEl.textContent = video.title || "Transcrição";
        langEl.textContent = "Idioma: --";
        wordsEl.textContent = "0 palavras";
        timeEl.textContent = "0 min leitura";
        textarea.value = "";
        textarea.classList.add("hidden");
        loadingEl.classList.remove("hidden");
        modal.classList.remove("hidden");

        try {
            const params = new URLSearchParams({
                videoId: video.videoId,
                lang: currentLang || "pt",
            });
            const data = await apiFetch(`/api/transcript?${params.toString()}`);
            langEl.textContent = `Idioma: ${data.language}`;
            wordsEl.textContent = `${formatNumber(data.wordCount)} palavras`;
            timeEl.textContent = `${data.readingTimeMinutes} min leitura`;
            textarea.value = data.transcript || "";
            textarea.classList.remove("hidden");
        } catch (err) {
            textarea.value = `Não foi possível extrair a transcrição: ${err.message}`;
            textarea.classList.remove("hidden");
        } finally {
            loadingEl.classList.add("hidden");
        }
    }

    // Radar de Concorrentes
    async function analyzeChannel(query, days) {
        if (!ensureApiKeyAvailable()) return;
        const skeleton = document.getElementById("radar-skeleton");
        const grid = document.getElementById("radar-videos-grid");
        grid.innerHTML = "";
        skeleton.classList.remove("hidden");

        try {
            const params = new URLSearchParams({ query, days });
            const data = await apiFetch(`/api/channel?${params.toString()}`);

            const channel = data.channel;
            if (channel && channel.channelId) {
                const followed = readJSON(KEYS.FOLLOWED_CHANNELS, []).filter(
                    (c) => c.channelId !== channel.channelId
                );
                followed.unshift(channel);
                writeJSON(KEYS.FOLLOWED_CHANNELS, followed);
                renderFollowedChannels();
            }

            renderVideosGrid("radar-videos-grid", data.videos || []);
            if (!data.videos || data.videos.length === 0) {
                showToast("Nenhum vídeo longo recente encontrado para este canal.");
            }
        } catch (err) {
            showToast(err.message);
        } finally {
            skeleton.classList.add("hidden");
        }
    }

    function renderFollowedChannels() {
        const list = document.getElementById("saved-channels-list");
        list.innerHTML = "";
        const channels = readJSON(KEYS.FOLLOWED_CHANNELS, []);

        channels.forEach((ch) => {
            const card = document.createElement("div");
            card.className = "channel-card card";

            const top = document.createElement("div");
            top.className = "channel-card-top";

            const avatar = document.createElement("img");
            avatar.className = "channel-avatar";
            avatar.src = ch.thumbnail || "";
            avatar.alt = ch.title || "";

            const info = document.createElement("div");
            const name = document.createElement("strong");
            name.textContent = ch.title || "";
            const subs = document.createElement("div");
            subs.className = "channel-meta";
            subs.textContent = `${formatNumber(ch.subscribers)} inscritos`;
            info.appendChild(name);
            info.appendChild(subs);

            top.appendChild(avatar);
            top.appendChild(info);
            card.appendChild(top);

            const actions = document.createElement("div");
            actions.className = "video-actions";

            const analyzeBtn = document.createElement("button");
            analyzeBtn.type = "button";
            analyzeBtn.className = "btn btn-primary btn-sm";
            analyzeBtn.textContent = "Analisar Agora";
            analyzeBtn.addEventListener("click", () => {
                const days = document.getElementById("radar-days").value;
                analyzeChannel(ch.channelId, days);
            });

            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.className = "btn btn-ghost btn-sm";
            removeBtn.textContent = "Remover";
            removeBtn.addEventListener("click", () => {
                const updated = readJSON(KEYS.FOLLOWED_CHANNELS, []).filter(
                    (c) => c.channelId !== ch.channelId
                );
                writeJSON(KEYS.FOLLOWED_CHANNELS, updated);
                renderFollowedChannels();
            });

            actions.appendChild(analyzeBtn);
            actions.appendChild(removeBtn);
            card.appendChild(actions);
            list.appendChild(card);
        });
    }

    // Oportunidades Salvas
    function updateSavedCounter() {
        const count = readJSON(KEYS.SAVED_VIDEOS, []).length;
        document.getElementById("saved-count-badge").textContent = String(count);
    }

    function toggleSaveOpportunity(video) {
        const saved = readJSON(KEYS.SAVED_VIDEOS, []);
        const exists = saved.some((v) => v.videoId === video.videoId);
        if (exists) {
            const updated = saved.filter((v) => v.videoId !== video.videoId);
            writeJSON(KEYS.SAVED_VIDEOS, updated);
            showToast("Oportunidade removida dos salvos.");
        } else {
            saved.unshift({ ...video, note: "" });
            writeJSON(KEYS.SAVED_VIDEOS, saved);
            showToast("Oportunidade salva com sucesso!", "success");
        }
        updateSavedCounter();
        renderSavedOpportunities();
    }

    function renderSavedOpportunities() {
        const grid = document.getElementById("saved-opportunities-grid");
        const empty = document.getElementById("saved-empty");
        const saved = readJSON(KEYS.SAVED_VIDEOS, []);
        grid.innerHTML = "";

        if (saved.length === 0) {
            empty.classList.remove("hidden");
            return;
        }
        empty.classList.add("hidden");

        saved.forEach((video) => {
            const card = document.createElement("div");
            card.className = "saved-card card";

            const title = document.createElement("a");
            title.className = "video-title";
            title.href = video.url || "#";
            title.target = "_blank";
            title.rel = "noopener noreferrer";
            title.textContent = video.title || "";

            const meta = document.createElement("div");
            meta.className = "channel-meta";
            meta.textContent = `${video.channelTitle || ""} • Score ${video.viralScore} • ${formatNumber(video.views)} views`;

            const noteInput = document.createElement("textarea");
            noteInput.className = "note-textarea";
            noteInput.placeholder = "Anote sua ideia de roteiro, título ou ângulo aqui...";
            noteInput.value = video.note || "";
            noteInput.addEventListener("input", (e) => {
                const list = readJSON(KEYS.SAVED_VIDEOS, []);
                const target = list.find((v) => v.videoId === video.videoId);
                if (target) {
                    target.note = e.target.value;
                    writeJSON(KEYS.SAVED_VIDEOS, list);
                }
            });

            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.className = "btn btn-ghost btn-sm";
            removeBtn.textContent = "Remover Oportunidade";
            removeBtn.addEventListener("click", () => {
                const updated = readJSON(KEYS.SAVED_VIDEOS, []).filter(
                    (v) => v.videoId !== video.videoId
                );
                writeJSON(KEYS.SAVED_VIDEOS, updated);
                updateSavedCounter();
                renderSavedOpportunities();
            });

            card.appendChild(title);
            card.appendChild(meta);
            card.appendChild(noteInput);
            card.appendChild(removeBtn);
            grid.appendChild(card);
        });
    }

    // Inicialização e Eventos
    document.addEventListener("DOMContentLoaded", () => {
        if (window.lucide) {
            window.lucide.createIcons();
        }

        initFavoriteNiches();
        renderFavoriteChips();
        renderFollowedChannels();
        renderSavedOpportunities();
        renderSearchHistory();
        updateSavedCounter();
        refreshApiStatus();

        const savedKey = localStorage.getItem(KEYS.API_KEY) || "";
        document.getElementById("api-key-input").value = savedKey;

        // Abas
        document.querySelectorAll(".nav-tab").forEach((btn) => {
            btn.addEventListener("click", () => switchTab(btn.dataset.tab));
        });

        // Busca
        document.getElementById("search-form").addEventListener("submit", (e) => {
            e.preventDefault();
            runSearch(document.getElementById("search-input").value);
        });

        // Reordenação instantânea em memória
        document.getElementById("filter-sort").addEventListener("change", (e) => {
            if (currentVideos.length > 0) {
                currentVideos = sortVideosLocally(currentVideos, e.target.value);
                renderVideosGrid("videos-grid", currentVideos);
            }
        });

        // Adicionar chip favorito
        document.getElementById("add-chip-btn").addEventListener("click", () => {
            const newNiche = window.prompt("Digite o nome do nicho favorito:");
            if (newNiche && newNiche.trim()) {
                const list = readJSON(KEYS.FAVORITE_NICHES, []);
                if (!list.includes(newNiche.trim())) {
                    list.push(newNiche.trim());
                    writeJSON(KEYS.FAVORITE_NICHES, list);
                    renderFavoriteChips();
                }
            }
        });

        // Radar
        document.getElementById("radar-form").addEventListener("submit", (e) => {
            e.preventDefault();
            const q = document.getElementById("radar-input").value.trim();
            const days = document.getElementById("radar-days").value;
            if (q) analyzeChannel(q, days);
        });

        // Modal de transcrição
        document.getElementById("close-modal-btn").addEventListener("click", () => {
            document.getElementById("transcript-modal").classList.add("hidden");
        });
        document.getElementById("transcript-modal").addEventListener("click", (e) => {
            if (e.target.id === "transcript-modal") {
                e.currentTarget.classList.add("hidden");
            }
        });
        document.getElementById("copy-transcript-btn").addEventListener("click", async () => {
            const text = document.getElementById("modal-transcript-text").value;
            if (!text) return;
            try {
                await navigator.clipboard.writeText(text);
                showToast("Transcrição copiada para a área de transferência!", "success");
            } catch {
                showToast("Não foi possível copiar automaticamente.");
            }
        });

        // Configurações da API
        document.getElementById("save-api-btn").addEventListener("click", () => {
            const val = document.getElementById("api-key-input").value.trim();
            localStorage.setItem(KEYS.API_KEY, val);
            refreshApiStatus();
            showToast("Chave API salva no navegador!", "success");
        });

        document.getElementById("clear-api-btn").addEventListener("click", () => {
            localStorage.removeItem(KEYS.API_KEY);
            document.getElementById("api-key-input").value = "";
            refreshApiStatus();
            showToast("Chave API removida.");
        });

        document.getElementById("test-api-btn").addEventListener("click", async () => {
            const val = document.getElementById("api-key-input").value.trim();
            if (val) localStorage.setItem(KEYS.API_KEY, val);
            try {
                await apiFetch("/api/search?q=youtube&days=7");
                refreshApiStatus();
                showToast("Conexão com a YouTube Data API v3 funcionando!", "success");
            } catch (err) {
                showToast(`Falha no teste: ${err.message}`);
            }
        });

        document.getElementById("clear-history-btn").addEventListener("click", () => {
            writeJSON(KEYS.SEARCH_HISTORY, []);
            renderSearchHistory();
            showToast("Histórico limpo.");
        });

        // Backup & Restauração (JSON sem cnr_api_key)
        document.getElementById("export-backup-btn").addEventListener("click", () => {
            const backup = {
                exportedAt: new Date().toISOString(),
                cnr_saved_videos: readJSON(KEYS.SAVED_VIDEOS, []),
                cnr_followed_channels: readJSON(KEYS.FOLLOWED_CHANNELS, []),
                cnr_favorite_niches: readJSON(KEYS.FAVORITE_NICHES, []),
                cnr_search_history: readJSON(KEYS.SEARCH_HISTORY, []),
            };
            const dateStr = new Date().toISOString().slice(0, 10);
            const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `backup-cacador-nichos-do-rei-${dateStr}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            showToast("Backup exportado com sucesso!", "success");
        });

        const importInput = document.getElementById("import-backup-input");
        document.getElementById("import-backup-btn").addEventListener("click", () => {
            importInput.value = "";
            importInput.click();
        });

        importInput.addEventListener("change", (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = () => {
                try {
                    const parsed = JSON.parse(String(reader.result || ""));
                    const expectedKeys = [
                        KEYS.SAVED_VIDEOS,
                        KEYS.FOLLOWED_CHANNELS,
                        KEYS.FAVORITE_NICHES,
                        KEYS.SEARCH_HISTORY,
                    ];

                    if (
                        !parsed ||
                        typeof parsed !== "object" ||
                        Array.isArray(parsed) ||
                        !expectedKeys.some((k) => Array.isArray(parsed[k]))
                    ) {
                        showToast("Arquivo de backup inválido ou sem dados compatíveis.");
                        return;
                    }

                    const merge = window.confirm(
                        "Deseja mesclar os dados do backup com seus itens atuais?\n\nOK = Mesclar com os atuais\nCancelar = Substituir tudo pelo backup"
                    );

                    if (merge) {
                        if (Array.isArray(parsed.cnr_saved_videos)) {
                            const curr = readJSON(KEYS.SAVED_VIDEOS, []);
                            const map = new Map(curr.map((v) => [v.videoId, v]));
                            parsed.cnr_saved_videos.forEach((v) => {
                                if (v && v.videoId && !map.has(v.videoId)) map.set(v.videoId, v);
                            });
                            writeJSON(KEYS.SAVED_VIDEOS, Array.from(map.values()));
                        }
                        if (Array.isArray(parsed.cnr_followed_channels)) {
                            const curr = readJSON(KEYS.FOLLOWED_CHANNELS, []);
                            const map = new Map(curr.map((c) => [c.channelId, c]));
                            parsed.cnr_followed_channels.forEach((c) => {
                                if (c && c.channelId && !map.has(c.channelId)) map.set(c.channelId, c);
                            });
                            writeJSON(KEYS.FOLLOWED_CHANNELS, Array.from(map.values()));
                        }
                        if (Array.isArray(parsed.cnr_favorite_niches)) {
                            const curr = readJSON(KEYS.FAVORITE_NICHES, []);
                            const merged = Array.from(new Set([...curr, ...parsed.cnr_favorite_niches]));
                            writeJSON(KEYS.FAVORITE_NICHES, merged);
                        }
                        if (Array.isArray(parsed.cnr_search_history)) {
                            const curr = readJSON(KEYS.SEARCH_HISTORY, []);
                            const merged = [...parsed.cnr_search_history, ...curr].slice(0, 15);
                            writeJSON(KEYS.SEARCH_HISTORY, merged);
                        }
                    } else {
                        if (Array.isArray(parsed.cnr_saved_videos)) {
                            writeJSON(KEYS.SAVED_VIDEOS, parsed.cnr_saved_videos);
                        }
                        if (Array.isArray(parsed.cnr_followed_channels)) {
                            writeJSON(KEYS.FOLLOWED_CHANNELS, parsed.cnr_followed_channels);
                        }
                        if (Array.isArray(parsed.cnr_favorite_niches)) {
                            writeJSON(KEYS.FAVORITE_NICHES, parsed.cnr_favorite_niches);
                        }
                        if (Array.isArray(parsed.cnr_search_history)) {
                            writeJSON(KEYS.SEARCH_HISTORY, parsed.cnr_search_history.slice(0, 15));
                        }
                    }

                    renderFavoriteChips();
                    renderFollowedChannels();
                    renderSavedOpportunities();
                    renderSearchHistory();
                    updateSavedCounter();
                    showToast("Backup restaurado com sucesso!", "success");
                } catch {
                    showToast("Erro ao ler o arquivo JSON de backup.");
                }
            };
            reader.readAsText(file);
        });
    });
})();
