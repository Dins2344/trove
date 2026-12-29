# Recovering a wedged process

Drain the node from the load balancer first. Send SIGTERM and wait thirty seconds before escalating to SIGKILL. Confirm the health endpoint returns green before putting the node back in the pool.
