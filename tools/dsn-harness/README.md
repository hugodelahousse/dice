# Dice So Nice render harness

Runs an exported module's effects inside **Dice So Nice's real rendering code** (its `DiceScene`: renderer with
logarithmic depth, transparent dice materials, bloom / SMAA / gamma pipeline, HDR environment), outside Foundry.
Used to debug effects that look different in Foundry than in Dice Forge.

```bash
W=/tmp/dsn-harness; mkdir -p $W && cd $W
git clone --depth 1 https://gitlab.com/riccisi/foundryvtt-dice-so-nice.git dsn-src
npm init -y >/dev/null && npm i three@0.184.0 && ln -s $W/node_modules/three $W/three
mkdir pack && (cd pack && unzip -q /path/to/docs/foundry/<module>/<module>.zip && cp -r scripts/rt-*/* scripts/)
cd /path/to/repo
CFG=$(python3 -c "import json,urllib.parse;print(urllib.parse.quote(json.dumps({'preset':'firework'})))")
DSN_WORK=$W node tools/dsn-harness/run.mjs /tmp/out "cfg=$CFG" 500,900   # add &glow=0 &aa=none &emissive=0 &kind=fumble
```
