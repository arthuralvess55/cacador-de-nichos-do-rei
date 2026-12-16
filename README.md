# Caçador de Nichos do Rei

Aplicação web full-stack para **descoberta de temas virais** e **engenharia reversa de vídeos longos no YouTube**, projetada com arquitetura **Serverless (Python + Flask)** na **Vercel** e interface Dark Mode responsiva (*Kingdom Aesthetic*).

---

## Proposta de Valor

Criadores de conteúdo e estrategistas de YouTube perdem horas procurando manualmente quais temas estão gerando tração real em vídeos longos. O **Caçador de Nichos do Rei** automatiza essa inteligência de mercado:

- **Descobre vídeos longos com alto potencial viral** usando um algoritmo proprietário de **Viral Score (0–100)**.
- **Identifica Outliers de Canais Pequenos** (canais com menos de 50 mil inscritos que estão batendo múltiplos de visualizações muito acima da sua base).
- **Bloqueia Shorts na origem e nos detalhes**, garantindo foco 100% em vídeos longos.
- **Analisa padrões léxicos dos títulos vencedores** (números, perguntas, comparações, tamanho médio, palavras-chave e bigramas em alta).
- **Extrai transcrições completas sem gastar cota da YouTube Data API v3**.
- **Monitora concorrentes sob demanda** por URL, `@handle` ou `channelId`.

---

## Arquitetura Técnica

- **Backend Serverless:** Python 3.11+ com **Flask** (`api/index.py`) configurado para execução serverless na Vercel (`@vercel/python`).
- **Motor de Dados:** `api/youtube_service.py` integrado à **YouTube Data API v3** (`google-api-python-client`) com otimização de cota via chamadas em lote (*batch* de até 50 vídeos e canais por requisição).
- **NLP Léxico em Python Puro:** tokenização, remoção de stopwords (PT/EN/ES) e extração de palavras-chave e bigramas ponderados pelo `viralScore`.
- **Extração de Transcrições:** `youtube-transcript-api` sem consumo de cota da API oficial do Google.
- **Frontend SPA:** HTML5, CSS3 (*Dark Mode* `#0D0D0D` / `#161616` / `#E50914` / `#F59E0B`) e JavaScript ES6+ puro (`static/js/app.js`) com proteção estrita contra XSS (`createElement` + `textContent`).
- **Persistência Local:** `localStorage` do navegador (`cnr_api_key`, `cnr_saved_videos`, `cnr_followed_channels`, `cnr_favorite_niches`, `cnr_search_history`), sem necessidade de banco de dados externo.

---

## Algoritmo do Viral Score (0–100) e Filtro Anti-Shorts

### Viral Score (0–100)
Cada vídeo longo é avaliado por uma ponderação normalizada de três pilares:
1. **Multiplicador Views / Inscritos (45%):** escala logarítmica onde `10x+` atinge pontuação máxima.
2. **Velocidade (`viewsPerHour`) (35%):** escala logarítmica normalizada medindo a tração por hora desde a publicação.
3. **Taxa de Engajamento (20%):** `(likes + comentários) / views`, onde `8%+` atinge pontuação máxima.
4. **Bônus Outlier (+8 pontos, teto 100):** aplicado quando `subscribers < 50.000` e `viewsToSubsRatio >= 2.0`.

### Filtro Anti-Shorts em Dupla Camada
- **Camada 1 (Origem):** parâmetros `type="video"` e `videoDuration="medium"` na chamada `search().list()`.
- **Camada 2 (Detalhes):** conversão de `contentDetails.duration` (ISO 8601 via `isodate`) descartando qualquer vídeo com duração `<= 65` segundos ou com `#shorts` no título/descrição.

---

## Estrutura de Diretórios

```text
cacador-de-nichos-do-rei/
├── api/
│   ├── index.py              # Aplicação Flask e rotas REST (/api/status, /api/search, /api/channel, /api/transcript)
│   └── youtube_service.py    # Motor de dados, Viral Score, Filtro Anti-Shorts, NLP e Transcrições
├── static/
│   ├── css/
│   │   └── style.css         # Design System Dark Mode responsivo
│   └── js/
│       └── app.js            # Lógica SPA, LocalStorage, fetch e proteção XSS
├── templates/
│   └── index.html            # Interface principal SPA
├── .env.example              # Modelo de variável de ambiente (YOUTUBE_API_KEY)
├── .gitignore
├── requirements.txt          # Dependências Python para Vercel
├── vercel.json               # Configuração de roteamento Serverless
└── README.md
```

---

## Como Rodar Localmente

1. **Clone o repositório e acesse a pasta:**
   ```bash
   git clone <url-do-repositorio>
   cd cacador-de-nichos-do-rei
   ```

2. **Crie e ative um ambiente virtual:**
   ```bash
   python -m venv venv
   # Windows:
   venv\Scripts\activate
   # Linux/macOS:
   source venv/bin/activate
   ```

3. **Instale as dependências:**
   ```bash
   pip install -r requirements.txt
   ```

4. **Configure sua chave da YouTube Data API v3 (opcional no servidor, pois também pode ser inserida pela interface):**
   ```bash
   cp .env.example .env
   # Edite o .env e preencha YOUTUBE_API_KEY=sua_chave_aqui
   ```

5. **Execute o servidor Flask:**
   ```bash
   flask --app api/index run --debug
   ```
   Acesse `http://127.0.0.1:5000` no navegador.

---

## Deploy Gratuito na Vercel

1. Faça push do repositório para o **GitHub**.
2. Acesse [vercel.com](https://vercel.com), clique em **Add New Project** e importe o repositório.
3. Em **Environment Variables**, adicione (opcional, caso queira chave padrão no servidor):
   - `YOUTUBE_API_KEY` = `sua_chave_do_google_cloud`
4. Clique em **Deploy**. O arquivo `vercel.json` já roteia `/static/*` para os arquivos estáticos e `/*` para `api/index.py`.
