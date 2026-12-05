#!/bin/bash
# Un giro completo di aggiornamento, dentro il contenitore sul PC con la GPU. Lo avvia ml/aggiorna.py.
set -euo pipefail
cd /work/ml
echo "== 1/6 disegni nuovi"
python -u aggiorna_disegni.py || echo "disegni non aggiornati (rete?): si continua con quelli presenti"
echo "== 2/6 etichette per le immagini nuove"
python -u etichetta.py
echo "== 3/6 edifici che il modello non trova"
python -u correggi.py
echo "== 4/6 rilevatore"
python -u train_v2.py --minutes "${MINUTI:-100}" --pool-device cpu --real-pool 16000 --synth-pool 7000 \
  --workers 8 --top-levels 3 --skip hf_
echo "== 5/6 muri"
if [ "${MINUTI_MURI:-45}" != "0" ]; then python -u wall_train.py --minutes "${MINUTI_MURI:-45}"; fi
echo "== 6/6 confronto"
python -u confronta.py /work/rapporto.json
echo "GIRO COMPLETATO"
