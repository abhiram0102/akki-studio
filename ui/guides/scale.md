# Capacity and operability

## Topics
throughput,scale,scaling,latency,capacity,replicas,high availability

## Checks
Start with request mix and peak arrival rate. Estimate concurrency as arrival rate times mean service time with consistent units. Model storage growth, connection budgets and hot partitions. Verify with representative load and define latency and error thresholds, backpressure, rollback and restore objectives. Label all unmeasured assumptions.
