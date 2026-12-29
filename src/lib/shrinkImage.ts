// 휴대폰 사진은 올리기 전에 줄임 — 원본(4~8MB)을 그대로 올리면 올리기도 보기도 느림.
//   긴 변 1800px · JPEG 82% (서류 글씨 읽기에 충분). 못 줄이면(HEIC 를 못 읽는 브라우저 등) 원본 그대로.
//   일정 첨부(ScheduleDetail 의 compressImage)와 같은 기준 — 세무 탭 사업자등록증 첨부에서 씀.
export async function shrinkImage(file: File): Promise<{ blob: Blob; name: string; type: string }> {
  const asIs = { blob: file as Blob, name: file.name, type: file.type };
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size < 600 * 1024) return asIs;
  try {
    const bmp = await createImageBitmap(file);
    const ratio = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * ratio);
    canvas.height = Math.round(bmp.height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return asIs;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? { blob, name: file.name.replace(/\.\w+$/, "") + ".jpg", type: "image/jpeg" } : asIs;
  } catch {
    return asIs;
  }
}
