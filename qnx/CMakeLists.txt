cmake_minimum_required(VERSION 3.16)
project(ifas_qnx_event_service LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(Threads REQUIRED)

add_executable(ifas-event-service src/main.cpp)
target_compile_options(ifas-event-service PRIVATE -Wall -Wextra -Wpedantic)
target_link_libraries(ifas-event-service PRIVATE Threads::Threads)
if(CMAKE_SYSTEM_NAME STREQUAL "QNX")
  target_link_libraries(ifas-event-service PRIVATE socket)
endif()
