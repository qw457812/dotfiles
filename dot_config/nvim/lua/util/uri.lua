---@diagnostic disable: deprecated

---@class util.uri
---@field decode fun(str: string): string
---@field encode fun(str: string, rfc?: "rfc2396"|"rfc2732"|"rfc3986"): string
---@field from_buf fun(buf: integer): string
---@field from_fname fun(path: string): string
---@field to_buf fun(uri: string): integer
---@field to_fname fun(uri: string): string
local M = vim.uri
  or {
    decode = vim.uri_decode,
    encode = vim.uri_encode,
    from_buf = vim.uri_from_bufnr,
    from_fname = vim.uri_from_fname,
    to_buf = vim.uri_to_bufnr,
    to_fname = vim.uri_to_fname,
  }

return M
