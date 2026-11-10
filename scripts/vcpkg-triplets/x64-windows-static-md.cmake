# Bibliotecas estáticas con CRT dinámico (/MD), como espera Rust/Tauri. Solo release.
set(VCPKG_TARGET_ARCHITECTURE x64)
set(VCPKG_CRT_LINKAGE dynamic)
set(VCPKG_LIBRARY_LINKAGE static)
set(VCPKG_BUILD_TYPE release)
