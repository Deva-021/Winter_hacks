import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
os.environ.setdefault("WARMSEAT_STORE", "local")
os.environ.setdefault("WARMSEAT_LOCAL_STORE",
                      os.path.join(os.path.dirname(__file__), "..", ".local",
                                   "test_state.json"))
