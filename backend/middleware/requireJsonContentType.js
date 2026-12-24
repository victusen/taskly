export function requireJsonContentType(req, res, next) {
  if (req.is("application/json")) return next();

  const missingContentType = !req.get("content-type");
  return res.status(415).json({
    success: false,
    code: "UNSUPPORTED_CONTENT_TYPE",
    message: missingContentType
      ? "The Content-Type header is required. This endpoint accepts application/json; add that header and send a JSON request body."
      : "This endpoint accepts application/json only. Set Content-Type: application/json and send a JSON request body.",
  });
}
