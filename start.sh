#!/QOpenSys/pkgs/bin/bash
export LIBPATH=/QOpenSys/pkgs/lib
export PATH=/QOpenSys/pkgs/bin:$PATH
export PASE_LANG=EN_US.UTF-8
cd /www/nodejs/cable3d
exec node server.js >> /www/nodejs/cable3d/server.log 2>&1
