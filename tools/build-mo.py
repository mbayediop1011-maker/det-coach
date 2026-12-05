#!/usr/bin/env python3
"""Recalcule, dans content/mots-outils.json, les chaînes contenues dans chaque phrase
(champ chains) et le drapeau level3 (phrase contenant une chaîne de niveau 2).
Signale les chaînes présentes dans moins de 2 phrases : le contrôle différé a besoin
d'une phrase DIFFÉRENTE de la première fois.
Usage : python3 tools/build-mo.py"""
import json, os, re
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path = os.path.join(root, 'content', 'mots-outils.json')
d = json.load(open(path))
toks = lambda s: re.sub(r"[^a-z' ]", " ", s.lower().replace("’", "'")).split()
def contains(sent, chain):
    t, c = toks(sent), toks(chain)
    return any(t[i:i + len(c)] == c for i in range(len(t) - len(c) + 1))
for i, s in enumerate(d['sentences'], 1):
    s.setdefault('id', f's{i:03d}')
    s['chains'] = [c['id'] for c in d['chains'] if contains(s['text'], c['text'])]
    s['level3'] = bool(s.get('given')) or any(c.startswith('c2') for c in s['chains'])
cover = {c['id']: sum(c['id'] in s['chains'] for s in d['sentences']) for c in d['chains']}
json.dump(d, open(path, 'w'), ensure_ascii=False, indent=1)
low = [f"{c['id']} « {c['text']} » ({cover[c['id']]})" for c in d['chains'] if cover[c['id']] < 2]
print(len(d['chains']), 'chaînes,', len(d['sentences']), 'phrases,', sum(s['level3'] for s in d['sentences']), 'au niveau 3')
print('Chaînes dans moins de 2 phrases :', ', '.join(low) if low else 'aucune')
