export function profileContainsVerificationCode(verificationCode, profile) {
  const normalizeText = (value) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[_\s-]+/g, " ")
      .replace(/\s+/g, " ");

  const compactText = (value) =>
    String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");

  const profileFields = [
    profile?.firstName,
    profile?.lastName,
    profile?.country,
    profile?.city,
    profile?.organization,
    profile?.handle,
    profile?.vkId,
    profile?.openId,
  ];

  const publicText = profileFields
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) => normalizeText(value))
    .join(" ");

  const normalizedCode = normalizeText(verificationCode);
  const codeCandidates = new Set(
    [
      normalizedCode,
      normalizedCode.replace(/\s+/g, ""),
      normalizedCode.replace(/-/g, ""),
      normalizedCode.replace(/\s+/g, "-").replace(/-+/g, "-"),
      compactText(verificationCode),
      compactText(normalizedCode),
    ].filter(Boolean),
  );
  const publicCompact = compactText(publicText);

  return [...codeCandidates].some((candidate) => {
    const lowered = String(candidate).toLowerCase();
    const compactCandidate = compactText(lowered);
    return (
      publicText.includes(lowered) ||
      publicText.includes(lowered.replace(/-/g, " ")) ||
      publicCompact.includes(compactCandidate)
    );
  });
}
