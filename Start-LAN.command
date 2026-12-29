#!/bin/zsh
# Run only on the machine hosting the private game.
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
for runtime in "$(command -v node || true)" "$HOME"/.nvm/versions/node/*/bin/node(NOn); do
  [[ -x "$runtime" && -f "$runtime" ]] || continue
  if "$runtime" -e "process.exit(parseInt(process.versions.node, 10) >= 22 ? 0 : 1)"; then
    exec "$runtime" RoomServer.mjs --lan
  fi
done
case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in
  [zZ][hH]|[zZ][hH][_.@-]*)
    print '请先安装 Node.js 22 或更新版本。也可以直接打开 SunsetBay.html 体验单机和同浏览器联机。'
    read -r '?按回车退出。' ;;
  *)
    print 'Install Node.js 22 or later, or open SunsetBay.html to play solo or in the same browser.'
    read -r '?Press Return to exit.' ;;
esac
