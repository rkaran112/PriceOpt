FROM node:22-slim AS ui
WORKDIR /build
COPY package*.json ./
RUN npm ci
COPY index.html main.tsx style.css ./
RUN npm run build
FROM python:3.13-slim
WORKDIR /app
RUN pip install --no-cache-dir fastapi==0.117.1 uvicorn==0.40.0
COPY app.py pricing.py ./
COPY reports/dashboard.json reports/
COPY --from=ui /build/dist dist/
USER 10001
EXPOSE 8000
CMD ["python","-m","uvicorn","app:app","--host","0.0.0.0"]
