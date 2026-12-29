# HTTP client

`parseRetryAfter(header)` accepts either seconds or an HTTP date and returns a delay in milliseconds. The client caps it at one minute.
