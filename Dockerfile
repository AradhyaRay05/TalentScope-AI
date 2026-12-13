FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    OPENCV_FFMPEG_CAPTURE_OPTIONS="threads;1"

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    libsm6 \
    libxext6 \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY ai-service/requirements.txt ./ai-service/requirements.txt
RUN pip install --upgrade pip && pip install -r ./ai-service/requirements.txt

COPY ai-service ./ai-service
COPY models ./models

WORKDIR /app/ai-service

EXPOSE 8080

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080}"]
