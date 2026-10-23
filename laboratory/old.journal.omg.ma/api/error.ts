import type { Request, Response, NextFunction } from 'express';

export default async function error(error: Error, _request: Request, response: Response, _next: NextFunction) {
    console.error(error);

    response.status(500).json({
        message: "internal server error"
    });
}