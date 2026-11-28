#!/usr/bin/env node
/* 테스트용 가짜 Claude Code CLI. 실제 CLI의 stream-json 출력 모양만 흉내 낸다.
 * FAKE_CLAUDE_MODE: ok(기본) · slow · text · not_logged_in · logged_out · hang · resume_lost
 * FAKE_CLAUDE_RECORD: 실행마다 { argv, cwd, stdin, nested } 한 줄을 이 파일에 덧붙인다.
 * FAKE_CLAUDE_REFS: 답에 넣을 refs(JSON 배열).
 * FAKE_CLAUDE_COUNT: 실행될 때마다(인자 무관) 한 줄을 이 파일에 덧붙인다.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const mode = process.env.FAKE_CLAUDE_MODE || 'ok';

// FAKE_CLAUDE_COUNT: 어떤 인자로든 실행될 때마다 한 줄씩 덧붙인다(동시 실행 수 확인용).
if (process.env.FAKE_CLAUDE_COUNT) fs.appendFileSync(process.env.FAKE_CLAUDE_COUNT, `${args[0] || ''}\n`);

if (args[0] === '--version') {
  process.stdout.write('9.9.9 (Claude Code)\n');
  process.exit(0);
}
if (args[0] === 'auth' && args[1] === 'status') {
  process.stdout.write(`${JSON.stringify({ loggedIn: mode !== 'logged_out', authMethod: mode === 'logged_out' ? 'none' : 'claude.ai' })}\n`);
  process.exit(0);
}

const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const valueAfter = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { stdin += chunk; });
process.stdin.on('end', async () => {
  if (process.env.FAKE_CLAUDE_RECORD) {
    fs.appendFileSync(process.env.FAKE_CLAUDE_RECORD, `${JSON.stringify({
      argv: args, cwd: process.cwd(), stdin, nested: Boolean(process.env.CLAUDECODE || process.env.CLAUDE_CODE_ENTRYPOINT),
    })}\n`);
  }
  const session = valueAfter('--resume') || crypto.randomUUID();
  emit({ type: 'system', subtype: 'init', session_id: session, tools: ['Glob', 'Grep', 'Read'], mcp_servers: [] });

  if (mode === 'hang') {
    setInterval(() => {}, 1000);
    return;
  }
  if (mode === 'not_logged_in') {
    emit({ type: 'result', subtype: 'success', is_error: true, session_id: session,
      result: 'Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again.' });
    process.exit(1);
  }
  if (mode === 'resume_lost' && valueAfter('--resume')) {
    process.stderr.write(`No conversation found with session ID: ${session}\n`);
    process.exit(1);
  }

  const pause = mode === 'slow' ? 1500 : 30;
  const snapshot = (/흐름도 원본: (\S+diagrams\.md)/.exec(valueAfter('--append-system-prompt') || '') || [])[1];
  emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Grep', input: { pattern: 'diagram', path: snapshot } }] } });
  await wait(pause);
  if (snapshot) emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: snapshot } }] } });
  await wait(pause);
  emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: path.join(process.cwd(), 'server.js') } }] } });
  await wait(pause);

  const refs = process.env.FAKE_CLAUDE_REFS ? JSON.parse(process.env.FAKE_CLAUDE_REFS) : [];
  const answer = {
    answer: valueAfter('--resume')
      ? '이어서 답합니다. 앞 질문과 같은 대화입니다.'
      : '가짜 답입니다.\n\n- 첫째: `validateOrder`에서 확인\n- 둘째: **수량**이 0이면 오류\n\n1. 입력 확인\n   - 수량 확인\n   - 배송지 확인\n2. 저장\n\n```\nconst ok = true;\n```',
    refs,
  };
  if (mode === 'text') {
    emit({ type: 'result', subtype: 'success', is_error: false, session_id: session, result: `\`\`\`json\n${JSON.stringify(answer)}\n\`\`\`` });
  } else {
    emit({ type: 'result', subtype: 'success', is_error: false, session_id: session, result: '', structured_output: answer });
  }
  process.exit(0);
});
