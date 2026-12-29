fn main() {
    println!("cargo:rerun-if-changed=src/autotype.h");
    println!("cargo:rerun-if-changed=src/capsule.h");
    println!("cargo:rerun-if-changed=src/guard.h");
    if std::env::var_os("CARGO_FEATURE_CUSTOM_PROTOCOL").is_some() {
        println!("cargo:rerun-if-changed=../dist");
    }
    println!("cargo:rerun-if-changed=src/native.cpp");
    cc::Build::new()
        .cpp(true)
        .flag("/std:c++17")
        .flag("/utf-8")
        .flag("/EHsc")
        .file("src/native.cpp")
        .compile("desktop");
    for name in [
        "gdiplus", "dwmapi", "shcore", "crypt32", "user32", "gdi32", "shell32", "ole32", "oleaut32",
    ] {
        println!("cargo:rustc-link-lib={name}");
    }
    tauri_build::build()
}
