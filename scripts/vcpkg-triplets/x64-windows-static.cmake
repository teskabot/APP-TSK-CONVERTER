# Todo estático, incluido el runtime de C/C++ (/MT): así la app no necesita el
# "Visual C++ Redistributable" (MSVCP140.dll) en la PC del usuario. Solo release.
set(VCPKG_TARGET_ARCHITECTURE x64)
set(VCPKG_CRT_LINKAGE static)
set(VCPKG_LIBRARY_LINKAGE static)
set(VCPKG_BUILD_TYPE release)
