import { spawn } from 'node:child_process';

// The filter may run a pipeline. Limit the whole group to one excerpt and one deadline.
const grouped = process.platform !== 'win32';
let active = 0;
export async function synthesize(executable, language, text, signal) {
  signal.throwIfAborted();
  if (active >= 2) throw new Error('busy');
  active++;
  try {
    const child = spawn(executable, [language], { stdio: ['pipe', 'pipe', 'ignore'], detached: grouped });
    const output = [];
    let size = 0;
    await new Promise((resolve, reject) => {
      const finish = (error) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        if (error) reject(error);
        else resolve();
      };
      const stop = () => {
        try {
          if (grouped && child.pid) process.kill(-child.pid, 'SIGKILL');
          else child.kill('SIGKILL');
        } catch { /* already exited */ }
        child.stdout.destroy();
        child.stdin.destroy();
        finish(new Error('speech stopped'));
      };
      const timer = setTimeout(stop, 25000);
      signal.addEventListener('abort', stop, { once: true });
      child.once('error', finish);
      child.stdin.once('error', stop);
      child.stdout.once('error', stop);
      child.stdout.on('data', (data) => {
        size += data.length;
        if (size > 2_000_000) stop();
        else output.push(data);
      });
      child.once('close', (code) => finish(code === 0 ? null : new Error('speech failed')));
      child.stdin.end(text);
    });
    const audio = Buffer.concat(output);
    if (audio.toString('ascii', 0, 3) !== 'ID3' && !(audio[0] === 255 && (audio[1] & 224) === 224)) throw new Error('expected MP3');
    return audio;
  } finally { active--; }
}
