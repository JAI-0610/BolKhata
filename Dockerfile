# Stage 1: Build React + Vite frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app

COPY package.json ./
COPY frontend/package.json ./frontend/

RUN npm install --workspace=frontend --include-workspace-root=false || npm install

COPY shared ./shared
COPY frontend ./frontend

RUN npm run build --workspace=frontend

# Stage 2: Python 3.11 + FastAPI + faster-whisper (int8 CPU) + SQLite
FROM python:3.11-slim AS runner
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV HOST=0.0.0.0
ENV PORT=3000
ENV WHISPER_MODEL=small
ENV WHISPER_COMPUTE_TYPE=int8
ENV WHISPER_DEVICE=cpu
ENV HF_HUB_DISABLE_XET=1
ENV BOLKHATA_DB_PATH=/app/backend/data/bolkhata.db

RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg && \
    rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

# Pre-download faster-whisper small int8 model during image build for instant startup
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8')"

COPY backend ./backend
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

RUN mkdir -p /app/backend/data

EXPOSE 3000

CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "3000"]
