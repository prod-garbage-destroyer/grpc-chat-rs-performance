fn main() {
    tonic_prost_build::compile_protos("proto/chat.proto")
        .expect("failed to compile proto definitions");
}
