import express from 'express';

export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.use((request, response) => {
  response.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
      details: {},
    },
  });
});

app.use((error, request, response, next) => {
  if (response.headersSent) return next(error);

  if (error instanceof SyntaxError && 'body' in error) {
    return response.status(400).json({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Request body must contain valid JSON.',
        details: { fields: [] },
      },
    });
  }

  console.error('Unhandled request error:', error.message);
  return response.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'An unexpected error occurred.',
      details: {},
    },
  });
});
