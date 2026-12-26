import os
import vapoursynth as vs
from fractions import Fraction
core = vs.core
core.num_threads = 4
core.max_cache_size = 180
core.std.LoadPlugin(os.path.join(os.path.dirname(os.path.abspath(__file__)), "rife.dll"))
# mpv supplies a variable-frame-rate clip, so derive a rational input time base.
fps = Fraction(float(container_fps)).limit_denominator(1001)
clip = video_in.std.AssumeFPS(fpsnum=fps.numerator, fpsden=fps.denominator)
matrix = "709" if clip.height >= 720 else "170m"
rgb = clip.resize.Bicubic(format=vs.RGBS, matrix_in_s=matrix)
smooth = core.rife.RIFE(rgb, model=37, factor_num=2, gpu_thread=2)
smooth.resize.Bicubic(format=clip.format.id, matrix_s=matrix).std.AssumeFPS(fpsnum=fps.numerator*2, fpsden=fps.denominator).set_output()
