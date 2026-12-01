#!/usr/bin/env python3
"""Remove enclosed neutral matte islands from a pre-segmented sprite sheet.

Run after coarse RGBA extraction and before anchor canonicalization. The input
must already contain meaningful transparency; this script is not a general
background remover.
"""

from __future__ import annotations

import argparse
import json
from collections import deque
from pathlib import Path

from PIL import Image, ImageFilter


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--frames", type=int, default=6)
    parser.add_argument("--cell-width", type=int, default=320)
    parser.add_argument("--cell-height", type=int, default=512)
    parser.add_argument("--alpha-threshold", type=int, default=16)
    parser.add_argument("--matte-min", type=int, default=225)
    parser.add_argument("--neutral-range", type=int, default=14)
    parser.add_argument("--max-matte-ratio", type=float, default=0.15)
    parser.add_argument("--min-transparent-ratio", type=float, default=0.05)
    parser.add_argument("--edge-shrink", type=int, choices=(0, 1), default=1)
    parser.add_argument("--edge-blur", type=float, default=0.45)
    return parser.parse_args()


def largest_component(
    mask: bytearray, width: int, height: int
) -> tuple[bytearray, int]:
    visited = bytearray(width * height)
    largest: list[int] = []
    component_count = 0

    for start, visible in enumerate(mask):
        if not visible or visited[start]:
            continue
        component_count += 1
        queue: deque[int] = deque([start])
        component: list[int] = []
        while queue:
            index = queue.popleft()
            if visited[index] or not mask[index]:
                continue
            visited[index] = 1
            component.append(index)
            y, x = divmod(index, width)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    next_x, next_y = x + dx, y + dy
                    if 0 <= next_x < width and 0 <= next_y < height:
                        neighbor = next_y * width + next_x
                        if mask[neighbor] and not visited[neighbor]:
                            queue.append(neighbor)
        if len(component) > len(largest):
            largest = component

    kept = bytearray(width * height)
    for index in largest:
        kept[index] = 1
    return kept, component_count


def clean_frame(
    frame: Image.Image, args: argparse.Namespace, frame_number: int
) -> tuple[Image.Image, dict[str, object]]:
    rgba = frame.convert("RGBA")
    pixels = list(rgba.get_flattened_data())
    total = len(pixels)
    visible_before = sum(
        1 for _red, _green, _blue, alpha in pixels if alpha >= args.alpha_threshold
    )
    transparent_ratio = 1 - visible_before / total
    if transparent_ratio < args.min_transparent_ratio:
        raise SystemExit(
            f"frame {frame_number} has no trustworthy pre-existing alpha "
            f"({transparent_ratio:.3f} transparent); run coarse segmentation first"
        )

    matte = bytearray(total)
    foreground = bytearray(total)
    matte_removed = 0
    for index, (red, green, blue, alpha) in enumerate(pixels):
        visible = alpha >= args.alpha_threshold
        neutral_matte = (
            visible
            and min(red, green, blue) >= args.matte_min
            and max(red, green, blue) - min(red, green, blue) <= args.neutral_range
        )
        if neutral_matte:
            matte[index] = 1
            matte_removed += 1
        elif visible:
            foreground[index] = 1

    matte_ratio = matte_removed / max(visible_before, 1)
    if matte_ratio > args.max_matte_ratio:
        raise SystemExit(
            f"frame {frame_number} matte removal ratio {matte_ratio:.3f} exceeds "
            f"{args.max_matte_ratio:.3f}; reject instead of damaging light identity details"
        )

    kept, component_count = largest_component(foreground, frame.width, frame.height)
    alpha_values = bytearray(total)
    detached_removed = 0
    for index, (_red, _green, _blue, alpha) in enumerate(pixels):
        if kept[index]:
            alpha_values[index] = alpha
        elif foreground[index]:
            detached_removed += 1

    alpha_image = Image.frombytes("L", rgba.size, bytes(alpha_values))
    if args.edge_shrink:
        alpha_image = alpha_image.filter(ImageFilter.MinFilter(3))
    if args.edge_blur > 0:
        alpha_image = alpha_image.filter(ImageFilter.GaussianBlur(args.edge_blur))

    cleaned = rgba.copy()
    cleaned.putalpha(alpha_image)
    return cleaned, {
        "frame": frame_number,
        "transparent_ratio_before": round(transparent_ratio, 6),
        "matte_pixels_removed": matte_removed,
        "matte_ratio": round(matte_ratio, 6),
        "foreground_components_before_filter": component_count,
        "detached_pixels_removed": detached_removed,
        "output_bbox": alpha_image.point(
            lambda value: 255 if value >= args.alpha_threshold else 0
        ).getbbox(),
    }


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
        cleaned, frame_report = clean_frame(frame, args, index + 1)
        output.alpha_composite(cleaned, (left, 0))
        report.append(frame_report)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    output.save(args.output)
    print(json.dumps({"output": str(args.output), "frames": report}, indent=2))


if __name__ == "__main__":
    main()
