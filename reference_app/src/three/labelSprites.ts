import * as THREE from "three";

export interface PillSpriteOptions {
  text: string;
  bgColor?: string;
  borderColor?: string;
  textColor?: string;
  fontSizePx?: number;
  worldHeight?: number;
  renderOrder?: number;
  depthTest?: boolean;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function createPillSprite(options: PillSpriteOptions): THREE.Sprite {
  const {
    text,
    bgColor = "rgba(11, 17, 32, 0.88)",
    borderColor = "rgba(56, 189, 248, 0.65)",
    textColor = "#F8FAFC",
    fontSizePx = 28,
    worldHeight = 0.56,
    renderOrder = 950,
    depthTest = false,
  } = options;

  const scale = 2;
  const font = `600 ${fontSizePx * scale}px "SFMono-Regular", Consolas, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;

  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d");
  let textWidth = text.length * fontSizePx * scale * 0.65;
  if (mCtx) {
    mCtx.font = font;
    textWidth = mCtx.measureText(text).width;
  }

  const padX = Math.round(fontSizePx * scale * 0.65);
  const padY = Math.round(fontSizePx * scale * 0.36);
  const width = Math.max(64, Math.ceil(textWidth + padX * 2));
  const height = Math.ceil(fontSizePx * scale * 1.2 + padY * 2);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    const borderW = 3;
    drawRoundedRect(
      ctx,
      borderW,
      borderW,
      width - borderW * 2,
      height - borderW * 2,
      (height - borderW * 2) / 2
    );
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.lineWidth = borderW;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    ctx.font = font;
    ctx.fillStyle = textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, width / 2, height / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(material);
  const aspect = width / height;
  sprite.scale.set(worldHeight * aspect, worldHeight, 1);
  sprite.renderOrder = renderOrder;
  return sprite;
}

export function disposeObject3DTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      obj.geometry?.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else if (mat) {
        mat.dispose();
      }
    } else if (obj instanceof THREE.Sprite) {
      obj.material.map?.dispose();
      obj.material.dispose();
    }
  });
}
