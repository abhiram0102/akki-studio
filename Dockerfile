FROM node:22-alpine AS build
WORKDIR /src
COPY package*.json ./
RUN npm ci
COPY ui ui
COPY api api
RUN npm run build
FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir fastapi==0.115.12 uvicorn==0.34.2 httpx==0.28.1 "pydantic>=2.11,<3"
RUN pip install --no-cache-dir "langgraph>=1.0,<2" "langgraph-checkpoint-sqlite>=3,<4"
COPY api/*.py ./
COPY api/harness harness
COPY api/routers routers
COPY benchmarks/repair /benchmarks/repair
COPY benchmarks/run.py benchmarks/validate.py benchmarks/calibrate.py benchmarks/qwen.jsonl benchmarks/compact.jsonl /benchmarks/
COPY benchmarks/external.py benchmarks/public-cases.json benchmarks/external.jsonl benchmarks/differential.jsonl /benchmarks/
COPY benchmarks/history.py benchmarks/compare.py benchmarks/flow*.jsonl benchmarks/history-*.jsonl /benchmarks/
RUN mkdir /data && chown 65534:65534 /data
ENV HARNESS_DB=/data/harness.db
COPY --from=build /src/dist public
USER 65534
CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000"]
