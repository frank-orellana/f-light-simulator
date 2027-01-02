p='apps/web/src/render/scene.ts'; s=open(p).read()
s=s.replace("    field = buildField(","    const t0 = performance.now();\n    field = buildField(",1).replace("    airfieldAids = createAirfieldAids(","    performance.measure('setMap', { start: t0 });\n    airfieldAids = createAirfieldAids(",1)
s=s.replace("    builds.run(true, undefined, vr ? 'headset' : 'screen');","    const t0 = performance.now();\n    builds.run(true, undefined, vr ? 'headset' : 'screen');\n    performance.measure('builds', { start: t0 });",1)
open(p,'w').write(s)
