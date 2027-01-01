# Double-clique sur ce fichier pour fabriquer l'installateur de Lumix Studio (sans fenetre de commandes).
import os
import runpy
import sys

here = os.path.dirname(os.path.abspath(__file__))
sys.argv[0] = os.path.join(here, "installateur", "construire.py")
runpy.run_path(sys.argv[0], run_name="__main__")
