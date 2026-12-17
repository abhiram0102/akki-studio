FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libseccomp2 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir "pytest>=8,<10"
WORKDIR /opt
COPY runner.py trace_job.py ./
CMD ["python","-B","runner.py"]
