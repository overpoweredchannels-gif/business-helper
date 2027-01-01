/** Read ordered pages without silently truncating lists at the API row limit. */
export async function allPages<T, E extends { message: string } = { message: string }>(
  load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: E | null }>
): Promise<{ data: T[] | null; error: E | null }> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await load(offset, offset + 499);
    if (result.error) return { data: null, error: result.error };
    rows.push(...(result.data ?? []));
    if ((result.data?.length ?? 0) < 500) return { data: rows, error: null };
  }
}
