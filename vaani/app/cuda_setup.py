"""Register the pip-installed NVIDIA CUDA DLL folders so ctranslate2 can find cuBLAS/cuDNN on Windows."""
import os, sys, glob

def setup_cuda_dlls():
    added = []
    base = os.path.join(sys.prefix, "Lib", "site-packages", "nvidia")
    for d in glob.glob(os.path.join(base, "*", "bin")):
        try:
            os.add_dll_directory(d)
        except (OSError, AttributeError):
            pass
        os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
        added.append(d)
    return added
