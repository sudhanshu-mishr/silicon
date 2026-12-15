"""Rebuild the browser corpus from local upstream Git clones. No network."""
import json
import subprocess
import sys
from pathlib import Path
from hashlib import sha1

root = Path(__file__).resolve().parents[1]
clones = Path(sys.argv[1])
axis = 'verilog-axis'
head = '48ff7a7e2ef782cf778d47910cf85835c64b1bce'
cases = {}


def add(key, name, rev, repo=axis, dependency=None, historical=False):
    def git(*args):
        return subprocess.check_output(['git', '-C', clones / repo, *args]).decode()

    def source(commit, module):
        path = 'rtl/' + module + '.v'
        return git('show', commit + ':' + path)

    commit = git('rev-parse', rev).strip()
    files = {name + '.v': source(commit, name)}
    job = dict(project='alexforencich/' + repo, commit=commit, files=files, main=name+'.v')
    if dependency:
        files[dependency + '.v'] = source(commit, dependency)
    if historical:
        parent = git('rev-parse', commit + '^').strip()
        job.update(parent=parent, before=source(parent, name),
                   diff=git('diff', '-U2', parent, commit, '--', 'rtl/' + name + '.v'))
    cases[key] = job


add('frame', 'axis_frame_len', '0b2066abe3d8983a120cb8afe598c2710f2e5be6', historical=True)
add('keep', 'axis_adapter', 'c1c3dc0b66e98a186878b32a4d65cdcd00eaa358', historical=True)
add('mask', 'axis_fifo', 'ccc15324a6aea80d6790a0f4f4bc125e8d5bfa9c', historical=True)
add('pause', 'axis_fifo', 'e493c6cdb4fd20939b7b9a613e9ab6fd7395ada2', historical=True)
add('ram', 'axil_ram', '516bd5dadc3365b7f9e225d2af8fe0b8d804fe53', 'verilog-axi')
add('arb', 'arbiter', head, dependency='priority_encoder')
add('crc', 'lfsr_crc', 'c1f86d036745935f3812ec6ddc7821c70ef4c9de', 'verilog-lfsr', 'lfsr')
add('priority', 'priority_encoder', head)
uart = (root / 'training/simpleuart.v').read_bytes()
blob = sha1(b'blob %d\0' % len(uart) + uart).hexdigest()
assert blob == '5ffef772ffe38d78ddda98a79a9f0db695274e88'
cases['uart'] = dict(project='YosysHQ/picorv32', blob=blob, main='simpleuart.v',
                     files={'simpleuart.v': uart.decode()})
(root / 'web/benchmarks.json').write_text(json.dumps(cases, indent=2) + '\n')
