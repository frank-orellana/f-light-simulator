// Finish pnpm android with the checked-in Gradle wrapper.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../apps/web/android/', import.meta.url));
const env = { ...process.env };
const cache = fileURLToPath(new URL('../.cache/android/', import.meta.url));
if (!env.JAVA_HOME && existsSync(cache)) {
  const jdk = readdirSync(cache).find(name => name.startsWith('jdk-21') && existsSync(join(cache, name, 'bin/java.exe')));
  if (jdk) env.JAVA_HOME = join(cache, jdk);
}
if (process.platform === 'win32') {
  if (env.LOCALAPPDATA && !env.ANDROID_SDK_ROOT) env.ANDROID_HOME ??= join(env.LOCALAPPDATA, 'Android/Sdk');
  execFileSync('cmd.exe', ['/d', '/c', '.\\gradlew.bat', 'assembleDebug'], { cwd, env, stdio: 'inherit' });
} else {
  execFileSync('./gradlew', ['assembleDebug'], { cwd, env, stdio: 'inherit' });
}
