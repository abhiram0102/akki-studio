FROM node:22-bookworm-slim AS javascript
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libseccomp2 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir "pytest>=8,<10"
COPY --from=javascript /usr/local/bin/node /usr/local/bin/node
WORKDIR /opt
COPY flow.py runner.py trace_job.py studio-node.cjs ./
CMD ["python","-B","runner.py"]
