#!/usr/bin/env python3
"""يشتق القارئ الصغير المرفق في الـAPK من PP-OCRv6_tiny_rec الرسمي (Apache-2.0): الطبقة الأخيرة تُقص من 6906 صنفًا
إلى الحروف اللاتينية وعلاماتها، فلا وزن يتغير ولا يُدرَّب شيء؛ احتمالات ما بقي تُعاد قسمتها بينها وحدها.
الاستعمال: ppocrv6_latin.py <مجلد الناتج>   (يحتاج onnx وnumpy وPyYAML)"""
import hashlib, pathlib, sys, urllib.request
import numpy as np, onnx, yaml
from onnx import numpy_helper

BASE = 'https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_rec_onnx/resolve/main/'
SOURCES = {'inference.onnx': '9ef676d6ed3c88256a2d92c640c44f25b0c40947e111b14b8be8f594091563e6', 'inference.yml': '66170210bad538e83fff3c4a3867e547d6bf20b50d64b20347c4b913f3034ea1'}
KEEP = set(map(chr, range(33, 127))) | set('ÀÁÂÃÄÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜàáâãäçèéêëìíîïñòóôõöùúûü¡¿…—–“”‘’·•♪♡♥★☆～')

out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
data = {}
for name, sha in SOURCES.items():
    data[name] = urllib.request.urlopen(BASE + name, timeout=120).read()
    assert hashlib.sha256(data[name]).hexdigest() == sha, f'{name}: upstream changed'
model = onnx.load_from_string(data['inference.onnx']); graph = model.graph
chars = [str(c) for c in yaml.safe_load(data['inference.yml'])['PostProcess']['character_dict']]
made = {o: n for n in graph.node for o in n.output}; init = {i.name: i for i in graph.initializer}
node = made[graph.output[0].name]; head = []
while len(head) < 2:                      # Softmax ← (Identity) ← Add(bias) ← MatMul(weight)
    if node.op_type in ('Add', 'MatMul'): head.append(node.input[1])
    node = made[node.input[0]]
bias, weight = head
index = [0] + [i + 1 for i, c in enumerate(chars) if c in KEEP] + [len(chars) + 1]   # فراغ CTC، الحروف، المسافة
for name, array in ((weight, numpy_helper.to_array(init[weight])[:, index]), (bias, numpy_helper.to_array(init[bias])[index])):
    init[name].CopyFrom(numpy_helper.from_array(array.copy(), name))
graph.output[0].type.tensor_type.shape.dim[2].dim_value = len(index)
del graph.value_info[:]
onnx.checker.check_model(model)
onnx.save(model, str(out / 'ppocrv6-tiny-latin.onnx'))
(out / 'ppocrv6-tiny-latin.txt').write_text('\n'.join(c for c in chars if c in KEEP))
