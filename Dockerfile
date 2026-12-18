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
COPY api/*.py ./
COPY --from=build /src/dist public
USER 65534
CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000"]
