// Stand-in for the system's tool that marks a file as having come from outside (MAILFILES_MARK_CMD). The connector
// calls it as it would call that tool: -w, the name of the mark, its value, then the files; or -p, the name, a file.
// It notes each call in MARK_RECORD_FILE as one line of JSON, and fails when the file named by MARK_ANSWER_FILE
// says "fail". It sets nothing on any file.
import fs from 'node:fs';
const [flag, name, ...rest] = process.argv.slice(2);
let answer = ''; try { answer = fs.readFileSync(process.env.MARK_ANSWER_FILE, 'utf8').trim(); } catch { answer = ''; }
if (process.env.MARK_RECORD_FILE) fs.appendFileSync(process.env.MARK_RECORD_FILE, `${JSON.stringify(flag === '-w' ? { flag, name, value: rest[0], files: rest.slice(1), answer } : { flag, name, files: rest, answer })}\n`);
if (answer === 'fail') { process.stderr.write('xattr: [Errno 1] Operation not permitted\n'); process.exit(1); }
if (flag === '-p') process.stdout.write('0081;00000000;Mail Files;\n');
