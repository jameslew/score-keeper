# Score Keeper sync server: shared game history API + the built web apps (dist/).
# Same setup as Release Radar: Python slim, UID/GID 568 (TrueNAS "apps" user), SQLite in /data.
FROM python:3.12-slim

ARG SCORE_KEEPER_REVISION=development
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATABASE_PATH=/data/score-keeper.db \
    STATIC_DIR=/app/dist \
    SCORE_KEEPER_REVISION=${SCORE_KEEPER_REVISION}

LABEL org.opencontainers.image.title="Score Keeper sync" \
      org.opencontainers.image.source="https://github.com/jameslew/score-keeper" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.revision="${SCORE_KEEPER_REVISION}"

WORKDIR /app
COPY server/requirements.txt ./server/requirements.txt
RUN pip install --no-cache-dir -r server/requirements.txt \
    && groupadd --gid 568 app \
    && useradd --uid 568 --gid 568 --no-create-home --shell /usr/sbin/nologin app \
    && mkdir -p /data && chown 568:568 /data

COPY server/__init__.py server/app.py ./server/
COPY dist ./dist

USER 568:568
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/api/health', timeout=3)"
CMD ["uvicorn", "server.app:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
