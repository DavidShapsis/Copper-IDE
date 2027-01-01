const assert = require('assert');
const T = require('../src/todos');
const texts = (code, lang, errors) =>
  T.scan(code, lang, errors).map(x => `${x.line + 1} ${x.text}`);

// like the FlatSat file this was made for
const PY = `# AUTHOR: David
"""
You will need to complete the take_photo() function and configure the VARIABLES section
"""
import time

THRESHOLD = 9.5
REPO_PATH = ""   #Your github repo path: ex. /home/pi/FlatSatChallenge
FOLDER = None
url = "http://x.org/#TODO not a comment"

def git_push():
    """Sends the pictures."""
    print("ok")


def take_photo(name,
               size=3):
    """
    Takes a picture when the FlatSat is shaken.
    """
    while True:
        print(size)
        #PAUSE
        # TODO: take a picture
        # FIXME

def later():
    # not implemented
    pass

class A:
    def go(self):
        ...
    async def stop(self): 
        raise NotImplementedError("x")
    def fine(self):
        return 1
`;
assert.deepEqual(texts(PY, 'python', [{ line: 4, message: 'Import "time" failed\nmore' }]), [
  '3 You will need to complete the take_photo() function and configure the VARIABLES section',
  '5 Fix: Import "time" failed',
  '8 Set REPO_PATH: Your github repo path: ex. /home/pi/FlatSatChallenge',
  '9 Set FOLDER',
  '25 Take a picture',
  '26 Finish this part',
  '29 Not implemented',
  '33 Write go()',
  '35 Write stop()',
]);
assert.deepEqual(
  texts(
    `int x = 1; // TODO(david) - rename\nvoid setup() {\n  // your code here\n}\nvoid loop() {}\nint add(int a, int b) {\n  return a + b;\n}\n/* fill this in\n */\nconst char* s = "// TODO no";\nif (x) {\n}\npublic static void main(String[] a) {\n  throw new UnsupportedOperationException();\n}\n`,
    'cpp',
  ),
  ['1 Rename', '3 Your code here', '5 Write loop()', '9 Fill this in', '14 Write main()'],
);
assert.deepEqual(texts('x = 1\ny = "it is done"  # all good, mastodon\n', 'python'), []);
assert.deepEqual(texts('<p>a</p>\n<!-- TODO: add a title -->\n', 'html'), ['2 Add a title']);
assert.deepEqual(texts('', 'python'), []);

assert.deepEqual(
  T.readList(
    'Sure:\n```json\n[{"line": 99, "text": "write it"}, {"line":"2","text":"b"}, {"text":""}]\n```',
    10,
  ),
  [
    { line: 9, text: 'Write it' },
    { line: 1, text: 'B' },
  ],
);
assert.deepEqual(T.readList('[]', 5), []);
assert.throws(() => T.readList('Error: you are out of credits', 5));

const code = 'import a\n\ndef f():\n    pass\n\ndef g():\n    pass\n';
const fix = T.readFix(
  'WHY: It adds.\n<<<<<<< OLD\nimport a\n=======\nimport a\nimport b\n>>>>>>> NEW\n<<<<<<< OLD\n    pass\n=======\n    return b.x\n>>>>>>> NEW\n',
  code,
  5,
);
assert.equal(fix.why, 'It adds.');
assert.deepEqual(fix.edits, [
  { line: 0, old: ['import a'], now: ['import a', 'import b'] },
  { line: 6, old: ['    pass'], now: ['    return b.x'] },
]);
assert.deepEqual(T.difference(fix.edits[0]), [
  { kind: ' ', text: 'import a' },
  { kind: '+', text: 'import b' },
]);
assert.deepEqual(T.readFix('CANNOT: Only you know the path.', code, 0), {
  cannot: 'Only you know the path.',
});
assert.throws(
  () => T.readFix('<<<<<<< OLD\nnope\n=======\nx\n>>>>>>> NEW', code, 0),
  /wrong place/,
);
assert.throws(() => T.readFix('<<<<<<< OLD\n\n=======\nx\n>>>>>>> NEW', code, 0), /wrong place/);
assert.throws(() => T.readFix('I did it!', code, 0), /no change/);
// taking lines away, and Windows line ends
assert.deepEqual(
  T.readFix('<<<<<<< OLD\r\nimport a\r\n=======\r\n>>>>>>> NEW', code.replace(/\n/g, '\r\n'), 0)
    .edits,
  [{ line: 0, old: ['import a'], now: [] }],
);
assert.deepEqual(T.readFix('<<<<<<< OLD\n\n=======\nprint(1)\n>>>>>>> NEW', '', 0).edits[0].now, [
  'print(1)',
]);
console.log('todos ok');
