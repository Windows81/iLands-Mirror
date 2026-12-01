#!/usr/bin/env python3
"""Normalize six-frame Home Scene sprite anchors on a fixed transparent grid."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image


def mask_bbox(frame: Image.Image, threshold: int) -> tuple[int, int, int, int] | None:
    alpha = frame.getchannel("A")
    return alpha.point(lambda value: 255 if value >= threshold else 0).getbbox()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--frames", type=int, default=6)
    parser.add_argument("--cell-width", type=int, default=320)
    parser.add_argument("--cell-height", type=int, default=512)
    parser.add_argument("--anchor-x", type=int, default=160)
    parser.add_argument("--ground-y", type=int, default=492)
    parser.add_argument("--alpha-threshold", type=int, default=16)
    parser.add_argument("--max-x-shift", type=int, default=32)
    parser.add_argument("--max-y-shift", type=int, default=96)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    source = Image.open(args.input).convert("RGBA")
    expected_size = (args.cell_width * args.frames, args.cell_height)
    if source.size != expected_size:
        raise SystemExit(f"expected {expected_size}, got {source.size}")

    output = Image.new("RGBA", expected_size, (0, 0, 0, 0))
    report: list[dict[str, object]] = []

    for index in range(args.frames):
        left = index * args.cell_width
        frame = source.crop((left, 0, left + args.cell_width, args.cell_height))
        anchor_bbox = mask_bbox(frame, args.alpha_threshold)
        content_bbox = mask_bbox(frame, 1)
        if anchor_bbox is None or content_bbox is None:
            raise SystemExit(f"frame {index + 1} has no visible pixels")

        x0, _y0, x1, y1 = anchor_bbox
        center_x = (x0 + x1 - 1) / 2
        ground_y = y1 - 1
        dx = round(args.anchor_x - center_x)
        dy = args.ground_y - ground_y
        if abs(dx) > args.max_x_shift or abs(dy) > args.max_y_shift:
            raise SystemExit(
                f"frame {index + 1} shift ({dx}, {dy}) exceeds configured limit"
            )

        cx0, cy0, cx1, cy1 = content_bbox
        destination = (cx0 + dx, cy0 + dy, cx1 + dx, cy1 + dy)
        if (
            destination[0] < 0
            or destination[1] < 0
            or destination[2] > args.cell_width
            or destination[3] > args.cell_height
        ):
            raise SystemExit(f"frame {index + 1} would clip at {destination}")

        normalized = Image.new(
            "RGBA", (args.cell_width, args.cell_height), (0, 0, 0, 0)
        )
        normalized.alpha_composite(
            frame.crop(content_bbox), (destination[0], destination[1])
        )
        output.alpha_composite(normalized, (left, 0))
        report.append(
            {
                "frame": index + 1,
                "source_bbox": anchor_bbox,
                "translation": {"x": dx, "y": dy},
                "normalized_bbox": mask_bbox(normalized, args.alpha_threshold),
            }
        )

    args.output.parent.mkdir(parents=True, exist_ok=True)
    output.save(args.output)
    print(json.dumps({"output": str(args.output), "frames": report}, indent=2))


if __name__ == "__main__":
    main()
