# uso: sheet.sh salida.png "lista" "fases" vista [ancho alto tamaño]
# Edge headless se lanza con PowerShell (desde Git Bash no escribe la captura); ruta corta 8.3 porque Start-Process no admite espacios
SP="$(cd "$(dirname "$0")" && pwd)"; M=$(cygpath -d "$SP" | tr '\' /)
URL="file:///${M}/pm3d.html?s=${7:-158}&ph=${3}&v=${4}${HAND:+&hand=$HAND}#${2}"
powershell.exe -NoProfile -Command "Start-Process -FilePath 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' -ArgumentList @('--headless=new','--use-angle=swiftshader','--enable-unsafe-swiftshader','--allow-file-access-from-files','--user-data-dir=${M}/edgeprof','--window-size=${5:-1340},${6:-1000}','--virtual-time-budget=60000','--hide-scrollbars','--screenshot=${M}/${1}','${URL}') -Wait -NoNewWindow" >/dev/null 2>&1
