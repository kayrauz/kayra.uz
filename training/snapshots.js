async function get(path, signal) {
  const response = await fetch(path, {signal});
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response;
}

export async function loadHistory() {
  const response = await get('/history');
  return response.json();
}

async function floats(path, signal) {
  const response = await get(path, signal);
  return new Float32Array(await response.arrayBuffer());
}

export async function loadSnapshot(step, signal) {
  const [first, second, signals] = await Promise.all([
    floats(`/activations/${step}/0`, signal),
    floats(`/activations/${step}/1`, signal),
    floats(`/signals/${step}`, signal),
  ]);
  return {layers: [first, second], signals};
}
