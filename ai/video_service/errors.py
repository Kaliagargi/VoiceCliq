"""One error type for the internal video API: machine code, user-safe message, HTTP status, retryability."""


class ServiceError(Exception):
    def __init__(self, code: str, message: str, status: int = 500, *, retryable: bool = True) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.retryable = retryable
