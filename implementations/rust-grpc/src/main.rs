use std::collections::HashMap;
use std::pin::Pin;
use std::sync::Arc;

use tokio::sync::RwLock;
use tokio_stream::wrappers::ReceiverStream;
use tokio_stream::{Stream, StreamExt};
use tonic::metadata::MetadataMap;
use tonic::{transport::Server, Request, Response, Status};
use uuid::Uuid;

pub mod chat {
    tonic::include_proto!("chat");
}

use chat::auth_server::{Auth, AuthServer};
use chat::chat_server::{Chat, ChatServer};
use chat::{AuthResponse, ChatMessage, LoginRequest, RegisterRequest};

type ChatStreamResponse =
    Pin<Box<dyn Stream<Item = Result<ChatMessage, Status>> + Send + 'static>>;

#[derive(Debug, Default)]
struct AuthState {
    users: RwLock<HashMap<String, String>>,
}

#[derive(Debug, Clone)]
struct AuthService {
    state: Arc<AuthState>,
}

impl AuthService {
    fn new() -> Self {
        Self {
            state: Arc::new(AuthState::default()),
        }
    }

    fn token_for(username: &str) -> String {
        format!("token-{}", username)
    }
}

#[tonic::async_trait]
impl Auth for AuthService {
    async fn register(
        &self,
        request: Request<RegisterRequest>,
    ) -> Result<Response<AuthResponse>, Status> {
        let req = request.into_inner();

        if req.password.len() < 8 {
            return Err(Status::invalid_argument("password too short"));
        }

        let mut users = self.state.users.write().await;
        if users.contains_key(&req.username) {
            return Err(Status::already_exists("user already exists"));
        }

        let user_id = format!("user-{}", users.len() + 1);
        users.insert(req.username.clone(), user_id.clone());

        println!(
            "[grpc][auth] register user={} display={} email={}",
            req.username, req.display_name, req.email
        );

        Ok(Response::new(AuthResponse {
            user_id,
            token: Self::token_for(&req.username),
        }))
    }

    async fn login(
        &self,
        request: Request<LoginRequest>,
    ) -> Result<Response<AuthResponse>, Status> {
        let req = request.into_inner();

        if req.password.len() < 8 {
            return Err(Status::unauthenticated("invalid password"));
        }

        let users = self.state.users.read().await;
        let user_id = users
            .get(&req.username)
            .cloned()
            .ok_or_else(|| Status::not_found("user not found"))?;

        println!("[grpc][auth] login user={}", req.username);

        Ok(Response::new(AuthResponse {
            user_id,
            token: Self::token_for(&req.username),
        }))
    }
}

#[derive(Debug, Clone)]
struct ChatService;

impl ChatService {
    fn new() -> Self {
        Self
    }

    fn user_from_metadata(metadata: &MetadataMap) -> String {
        let token = metadata
            .get("authorization")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("Bearer anonymous");

        token
            .strip_prefix("Bearer token-")
            .unwrap_or("anonymous")
            .to_string()
    }
}

#[tonic::async_trait]
impl Chat for ChatService {
    type ChatStreamStream = ChatStreamResponse;

    async fn chat_stream(
        &self,
        request: Request<tonic::Streaming<ChatMessage>>,
    ) -> Result<Response<Self::ChatStreamStream>, Status> {
        let sender = Self::user_from_metadata(request.metadata());
        println!("[grpc][chat] stream_open sender={}", sender);

        let mut inbound = request.into_inner();
        let (out_tx, out_rx) = tokio::sync::mpsc::channel(1024);

        tokio::spawn(async move {
            while let Some(result) = inbound.next().await {
                match result {
                    Ok(msg) => {
                        println!(
                            "[grpc][chat] recv id={} sender={} recipient={} type={} len={}",
                            msg.id,
                            msg.sender_id,
                            msg.recipient_id,
                            msg.r#type,
                            msg.content.len()
                        );

                        if out_tx
                            .send(Ok(ChatMessage {
                            id: msg.id,
                            sender_id: "server".to_string(),
                            recipient_id: msg.sender_id,
                            content: "ACK".to_string(),
                            timestamp: msg.timestamp,
                            r#type: 1,
                        }))
                            .await
                            .is_err()
                        {
                            break;
                        }
                    }
                    Err(err) => {
                        println!("[grpc][chat] stream_error error={}", err);
                        break;
                    }
                }
            }

            println!("[grpc][chat] stream_close sender={}", sender);
        });

        Ok(Response::new(
            Box::pin(ReceiverStream::new(out_rx)) as Self::ChatStreamStream
        ))
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let server_addr = std::env::var("SERVER_ADDR").unwrap_or_else(|_| "0.0.0.0:50051".to_string());
    let addr = server_addr.parse()?;

    println!("[grpc] server_boot addr={}", server_addr);
    println!("[grpc] instance_id={}", Uuid::new_v4());

    let auth_service = AuthService::new();
    let chat_service = ChatService::new();

    Server::builder()
        .add_service(AuthServer::new(auth_service))
        .add_service(ChatServer::new(chat_service))
        .serve(addr)
        .await?;

    Ok(())
}
