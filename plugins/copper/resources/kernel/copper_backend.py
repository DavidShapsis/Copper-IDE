"""Makes plt.show() put the picture under the cell."""
from matplotlib.backends.backend_agg import FigureCanvasAgg as FigureCanvas, FigureManagerBase as FigureManager  # noqa: F401


def show(*args, **kwargs):
    import sys
    sys.modules["copper_kernel"].figures()
