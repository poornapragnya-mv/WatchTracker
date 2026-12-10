#!/data/data/com.termux/files/usr/bin/bash
# Prints the address to open from your laptop or main phone.
PORT=$(grep -E '^PORT=' "$(dirname "$0")/../.env" 2>/dev/null | cut -d= -f2)
PORT=${PORT:-3000}
IP=$(ifconfig 2>/dev/null | awk '/wlan0/{f=1} f && /inet /{print $2; exit}')
[ -z "$IP" ] && IP=$(ip -4 addr show wlan0 2>/dev/null | awk '/inet /{sub(/\/.*/,"",$2); print $2; exit}')
if [ -n "$IP" ]; then
  echo "Open this on your other devices:  http://$IP:$PORT"
else
  echo "Could not detect it automatically. On the phone open Settings > Wi-Fi > (your network) and look for 'IP address'."
fi
