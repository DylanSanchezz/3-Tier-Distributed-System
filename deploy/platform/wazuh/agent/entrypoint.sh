#!/usr/bin/env sh
set -eu

MANAGER="${WAZUH_MANAGER:-wazuh-manager.wazuh.svc.cluster.local}"
AGENT_NAME="${WAZUH_AGENT_NAME:-$(hostname)}"

cat <<EOF > /var/ossec/etc/ossec.conf
<ossec_config>
  <client>
    <server>
      <address>${MANAGER}</address>
      <port>1514</port>
      <protocol>tcp</protocol>
    </server>
    <enrollment>
      <enabled>yes</enabled>
      <manager_address>${MANAGER}</manager_address>
      <port>1515</port>
      <agent_name>${AGENT_NAME}</agent_name>
    </enrollment>
  </client>

  <syscheck>
    <disabled>no</disabled>
    <frequency>1800</frequency>
    <scan_on_start>yes</scan_on_start>
    <directories check_all="yes" realtime="yes">/host-etc/rancher</directories>
    <directories check_all="yes">/etc/passwd,/etc/group</directories>
  </syscheck>

  <rootcheck>
    <disabled>no</disabled>
    <frequency>3600</frequency>
  </rootcheck>

  <localfile>
    <log_format>json</log_format>
    <location>/host-k3s-logs/audit.log</location>
  </localfile>

  <active-response>
    <disabled>yes</disabled>
  </active-response>
</ossec_config>
EOF

echo "Starting Wazuh agent '${AGENT_NAME}' targeting ${MANAGER}..."
/var/ossec/bin/wazuh-control start

# Keep container alive and forward agent log to stdout
exec tail -F /var/ossec/logs/ossec.log
