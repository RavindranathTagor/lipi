// Web interpretation of the parsing, thinking and writing states in the
// ExpoKit Dot Loader. Native browser animations run while the reader is busy.
function pose(mode, i, t) {
  const turn = 2 * Math.PI;
  if (mode === "reading") {
    const col = i % 6, row = Math.floor(i / 6);
    const light = Math.max(0, 1 - Math.abs(row - (t * 11 - 2)) / 2);
    return [(col-2.5)*11, (row-3.5)*10, .25+.75*light, .8+.48*light];
  }
  if (mode === "writing") {
    const k = i % 16;
    return [(k-7.5)*5.8, Math.sin(turn*(k/16-t))*13+(Math.floor(i/16)-1)*11,
      .4+.55*Math.sin(Math.PI*k/16), .76];
  }
  const y = (i + .5) / 24 - 1;
  const radius = Math.sqrt(1 - y*y), angle = i*2.39996 + t*turn;
  const depth = Math.cos(angle)*radius;
  return [radius*Math.sin(angle)*42, y*42, .58+.4*depth, .89+.35*depth];
}

export function dotLoader(host) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let state;
  function stop() {
    state = null;
    for (const animation of host.getAnimations({subtree:true})) animation.cancel();
    host.replaceChildren();
  }
  function play(mode) {
    if (state === mode) return;
    stop();
    state = mode;
    const still = motion.matches;
    const nodes = Array.from({length:48},(_,i) => {
      const dot = document.createElement("b");
      const frames = Array.from({length:still ? 1 : 33},(_,step) => {
        const [x,y,opacity,scale] = pose(mode,i,still ? .47 : step / 32);
        return {transform:"translate("+x+"cqi,"+y+"cqi) scale("+scale+")",opacity};
      });
      Object.assign(dot.style,frames[0]);
      if (!still) dot.animate(frames,{duration:mode === "thinking" ? 4600 : 1600,iterations:Infinity});
      return dot;
    });
    host.replaceChildren(...nodes);
  }
  motion.addEventListener("change",() => {
    if (!state) return;
    const mode = state;
    stop();
    play(mode);
  });
  return {play,stop};
}
