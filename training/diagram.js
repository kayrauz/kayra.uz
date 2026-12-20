export function createDiagram(paths, count, groups) {
  let bits = '', layer = 0;
  const graph = paths.getContext('2d');
  const activity = new Float32Array(2 * groups);
  const links = [];
  let graphWidth, graphHeight;

  function resizeGraph() {
    graphWidth = paths.clientWidth;
    graphHeight = paths.clientHeight;
    paths.width = graphWidth * devicePixelRatio;
    paths.height = graphHeight * devicePixelRatio;
    graph.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    drawGraph();
  }

  function update(snapshot, index, output, activeLayer) {
    layer = activeLayer;
    bits = output;
    links.length = 0;
    if (!snapshot) {
      bits = '';
      return drawGraph();
    }
    const {layers, signals} = snapshot;
    // Rows are source groups and columns are destinations, including MSB-first bits.
    const stride = groups * groups;
    const start = index * 2 * stride;
    for (let stage = 0; stage < 2; stage++) {
      const first = index * count;
      const groupSize = count / groups;
      let peak = 0;
      for (let group = 0; group < groups; group++) {
        let sum = 0;
        for (let i = 0; i < groupSize; i++) sum += layers[stage][first + group * groupSize + i];
        activity[stage * groups + group] = sum;
        peak = Math.max(peak, sum);
      }
      for (let i = 0; i < groups; i++) activity[stage * groups + i] /= peak || 1;
      const offset = start + stage * stride;
      for (let dest = 0; dest < groups; dest++) {
        let best = -1, runnerUp = -1;
        for (let src = 0; src < groups; src++) {
          const index = offset + src * groups + dest;
          if (best < 0 || signals[index] > signals[best]) {
            runnerUp = best;
            best = index;
          } else if (runnerUp < 0 || signals[index] > signals[runnerUp]) runnerUp = index;
        }
        for (const index of [best, runnerUp]) {
          if (signals[index] > 0) links.push({stage, src: Math.floor((index - offset) / groups), dest, primary: index === best});
        }
      }
    }
    drawGraph();
  }

  function drawGraph(phase = -1) {
    if (!graphWidth) return;
    graph.clearRect(0, 0, graphWidth, graphHeight);
    if (!bits) return;
    const gap = graphWidth / 3, pitch = graphHeight / groups;
    for (const {stage, src, dest, primary} of links) {
      const x = (stage + .5) * gap + 5, end = x + gap - (stage ? 15 : 10);
      const y = (src + .5) * pitch, bottom = (dest + .5) * pitch;
      const middle = (x + end) / 2;
      graph.strokeStyle = primary ? '#877bf5a6' : '#8175db52';
      graph.beginPath();
      graph.moveTo(x, y);
      graph.bezierCurveTo(middle, y, middle, bottom, end, bottom);
      graph.stroke();
      const t = phase * 2 - stage;
      if (primary && t >= 0 && t <= 1) {
        const u = 1 - t;
        graph.fillStyle = '#ecebff';
        graph.beginPath();
        graph.arc(x*u*u*u + 3*middle*t*u + end*t*t*t, y + (bottom-y)*t*t*(3-2*t), 1.7, 0, 2*Math.PI);
        graph.fill();
      }
    }
    graph.textAlign = 'center';
    graph.textBaseline = 'middle';
    graph.font = `${Math.min(13, pitch)}px monospace`;
    for (let row = 0; row < groups; row++) {
      const y = (row + .5) * pitch;
      for (let col = 0; col < 2; col++) {
        graph.beginPath();
        graph.arc((col + .5) * gap, y, 1.6 + 2.1 * activity[col * groups + row], 0, 2*Math.PI);
        graph.fillStyle = col === layer ? '#efedff' : '#9489f4';
        graph.fill();
      }
      graph.fillStyle = bits[row] === '1' ? '#fff' : '#aaa';
      graph.fillText(bits[row], 2.5 * gap, y);
    }
  }

  new ResizeObserver(resizeGraph).observe(paths);
  return {update, draw: drawGraph};
}
