/**
 * 로컬 실험 및 오프라인 정적 빌드용 OpenAI API 키 로더
 *
 * 우선순위:
 * 1) process.env.OPENAI_API_KEY
 * 2) lee-gpt/.env 또는 .env.local
 * 3) 로컬 개발 워크스페이스의 공용 .env (키 원문은 절대 로그/파일에 출력하지 않음)
 */
import fs from 'node:fs';
import path from 'node:path';

function parseEnvKey(filePath: string): string {
  if (!fs.existsSync(filePath)) return '';
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*OPENAI_API_KEY\s*=\s*['"]?([^'"\r\n#]+)['"]?/);
      if (m && m[1]?.trim()) return m[1].trim();
    }
  } catch {
    return '';
  }
  return '';
}

export function loadOpenAiApiKey(repoRoot: string): string {
  const fromEnv = process.env.OPENAI_API_KEY?.trim();
  if (fromEnv) return fromEnv;

  const candidates = [
    path.join(repoRoot, '.env.local'),
    path.join(repoRoot, '.env'),
    path.resolve(repoRoot, '..', 'x_president_analysis', 'x_president_analysis', '.env'),
  ];

  for (const p of candidates) {
    const k = parseEnvKey(p);
    if (k) return k;
  }
  return '';
}
