"""Create a seekable WebM playback copy in memory. Preserve the original in SQLite."""
import io
import sys
from fractions import Fraction
import av


def seekable(data):
    output = io.BytesIO()
    with av.open(io.BytesIO(data), format="webm") as src, av.open(output, "w", format="webm") as dst:
        targets = {}
        encoder = None
        for stream in src.streams:
            if stream.type == "video" and stream.codec_context.name not in ("vp8", "vp9"):
                if stream.width * stream.height > 4096 * 2160:
                    raise ValueError("Unexpected video dimensions")
                encoder = dst.add_stream("libvpx", rate=30)
                encoder.width, encoder.height = stream.width, stream.height
                encoder.pix_fmt = "yuv420p"
                encoder.codec_context.time_base = Fraction(1, 1000)
                encoder.codec_context.gop_size = 40
                encoder.bit_rate = 900000
                encoder.options = {"deadline": "realtime", "cpu-used": "6", "lag-in-frames": "0"}
                targets[stream.index] = encoder
            elif stream.type in ("video", "audio"):
                targets[stream.index] = dst.add_stream_from_template(stream)
        for packet in src.demux():
            target = targets.get(packet.stream.index)
            if target is None:
                continue
            if target is encoder:
                for frame in packet.decode():
                    dst.mux(encoder.encode(frame))
            elif packet.pts is not None:
                packet.stream = target
                dst.mux(packet)
        if encoder is not None:
            dst.mux(encoder.encode(None))
    return output.getvalue()


if __name__ == "__main__":
    sys.stdout.buffer.write(seekable(sys.stdin.buffer.read()))
