{
  "targets": [
    {
      "target_name": "mini-guard",
      "sources": ["src/miniGuard.cc"],
      "defines": ["NAPI_VERSION=8"],
      "conditions": [
        [
          "OS=='win'",
          {
            "libraries": ["-luser32.lib", "-ldwmapi.lib", "-lcomctl32.lib"]
          }
        ]
      ]
    }
  ]
}
