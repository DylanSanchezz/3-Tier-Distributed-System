# Minimal official Wazuh 4.9.2 Agent image for K3s DaemonSet (~30 MiB RAM per node)
FROM debian:bookworm-slim

ARG WAZUH_VERSION=4.9.2-1

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl procps lsb-release \
    && curl -fsSL "https://packages.wazuh.com/4.x/apt/pool/main/w/wazuh-agent/wazuh-agent_${WAZUH_VERSION}_amd64.deb" -o /tmp/wazuh-agent.deb \
    && WAZUH_MANAGER="wazuh-manager.wazuh.svc.cluster.local" dpkg -i /tmp/wazuh-agent.deb \
    && rm -rf /tmp/wazuh-agent.deb /var/lib/apt/lists/*

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
