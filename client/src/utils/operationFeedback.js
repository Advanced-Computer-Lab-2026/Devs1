let feedbackHandler;

export function registerOperationFeedback(handler) {
  feedbackHandler = handler;
  return () => { if (feedbackHandler === handler) feedbackHandler = undefined; };
}

export function captureOperationFeedback(type, options) {
  return feedbackHandler?.(type, options);
}
