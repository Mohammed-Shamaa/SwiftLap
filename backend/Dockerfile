FROM swift:6.2-jammy AS parser
WORKDIR /parser
COPY workers/swift-parser/ ./
RUN swift build -c release -j 2 --product SwiftLabParser --static-swift-stdlib \
    && cp "$(swift build -c release --show-bin-path)/SwiftLabParser" /SwiftLabParser

FROM mcr.microsoft.com/dotnet/sdk:10.0-noble AS api
WORKDIR /src
COPY src/SwiftLab.Api/ ./
RUN dotnet publish -c Release -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble
WORKDIR /app
COPY --from=api /out .
COPY --from=parser /SwiftLabParser /usr/local/bin/SwiftLabParser
ENV SwiftLab__ParserExecutable=/usr/local/bin/SwiftLabParser \
    ASPNETCORE_HTTP_PORTS=10000
USER $APP_UID
EXPOSE 10000
ENTRYPOINT ["dotnet", "SwiftLab.Api.dll"]
