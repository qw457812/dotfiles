--[[
vim_nav: switch Rime to ASCII before using Vim's normal-mode navigation keys.

Trime enables this processor with the `vim_nav` schema option. On desktop,
it follows the per-app `vim_mode` option. In Chinese mode, type jjjjj or
kkkkk as a standalone Tiger code. The fifth press clears the pending code
and switches to ASCII without sending those letters to Vim. This does not
change Vim's mode; use the usual Rime shortcut to switch back to Chinese.

Load as lua_processor@*vim_nav before speller, so the fifth press cannot
commit the four-letter Tiger code.
]]

return function(key, env)
  local letter = key:repr()
  if letter ~= "j" and letter ~= "k" then
    return 2
  end

  local context = env.engine.context
  if
    not (context:get_option("vim_nav") or context:get_option("vim_mode"))
    or context:get_option("ascii_mode")
    or context.caret_pos ~= #context.input
  then
    return 2
  end

  if context.input == string.rep(letter, 4) then
    context:clear()
    context:set_option("ascii_mode", true)
    return 1
  end
  return 2
end
