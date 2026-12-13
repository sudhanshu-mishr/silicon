const FPGARTL = (() => {
  function axi({ bits: b, input: n, output: m }) {
    return `// 32-bit AXI4-Lite peripheral. One outstanding transfer per channel.
module silicon_axi(
 input wire clk, input wire aresetn,
 input wire [11:0] s_axi_awaddr,input wire [2:0] s_axi_awprot,
 input wire s_axi_awvalid,output wire s_axi_awready,
 input wire [31:0] s_axi_wdata,input wire [3:0] s_axi_wstrb,
 input wire s_axi_wvalid,output wire s_axi_wready,
 output reg [1:0] s_axi_bresp,output reg s_axi_bvalid,input wire s_axi_bready,
 input wire [11:0] s_axi_araddr,input wire [2:0] s_axi_arprot,
 input wire s_axi_arvalid,output wire s_axi_arready,
 output reg [31:0] s_axi_rdata,output reg [1:0] s_axi_rresp,
 output reg s_axi_rvalid,input wire s_axi_rready
);
 localparam B=${b}, N=${n}, M=${m};
 reg [11:0] addr;
 reg [31:0] data;
 reg [3:0] mask;
 reg have_a,have_w,start,complete;
 reg [31:0] cycles;
 reg [N*B-1:0] features;
 wire [M*B-1:0] scores;
 wire [7:0] prediction;
 wire done,busy;
 silicon_dense core(.clk(clk),.reset(!aresetn),.start(start),.features(features),
    .busy(busy),.done(done),.prediction(prediction),.scores(scores));
 assign s_axi_awready=aresetn && !have_a && !s_axi_bvalid;
 assign s_axi_wready=aresetn && !have_w && !s_axi_bvalid;
 assign s_axi_arready=aresetn && !s_axi_rvalid;
 integer j;
 always @(posedge clk) begin
   if(!aresetn) begin
     have_a<=0; have_w<=0; s_axi_bvalid<=0; s_axi_rvalid<=0;
     start<=0; complete<=0; cycles<=0; features<=0;
     s_axi_bresp<=0; s_axi_rresp<=0; s_axi_rdata<=0;
   end else begin
     start<=0;
     if(start) cycles<=0;
     else if(busy) cycles<=cycles+1;
     if(done) complete<=1;
     if(s_axi_awready && s_axi_awvalid) begin addr<=s_axi_awaddr; have_a<=1; end
     if(s_axi_wready && s_axi_wvalid) begin data<=s_axi_wdata;mask<=s_axi_wstrb;have_w<=1;end
     if(s_axi_bready) s_axi_bvalid<=0;
     if(have_a && have_w) begin
       have_a<=0;have_w<=0;s_axi_bvalid<=1;s_axi_bresp<=0;
       if(addr[1:0]!=0 || busy || start) s_axi_bresp<=2;
       else if(addr==0) begin
         if(mask[0] && data[0]) begin start<=1; complete<=0; end
       end else if(addr>=12'h100 && addr<256+4*N) begin
         for(j=0;j<N;j=j+1)
           if(addr==256+4*j) begin
             if(mask[0]) features[j*B +: 8]<=data[7:0];
${b > 8 ? "             if(mask[1]) features[j*B+8 +: B-8]<=data[B-1:8];" : ""}
           end
       end else s_axi_bresp<=2;
     end
     if(s_axi_rready) s_axi_rvalid<=0;
     if(s_axi_arvalid && s_axi_arready) begin
       s_axi_rvalid<=1;s_axi_rresp<=0;s_axi_rdata<=0;
       case(s_axi_araddr)
         0:s_axi_rdata<={30'b0,complete,busy|start};
         4:s_axi_rdata<=prediction;
         8:s_axi_rdata<=cycles;
         12:s_axi_rdata<=32'h53494c14;
         default:begin
           if(s_axi_araddr[1:0]!=0 || s_axi_araddr<1024 || s_axi_araddr>=1024+4*M) s_axi_rresp<=2;
           else for(j=0;j<M;j=j+1)
             if(s_axi_araddr==1024+4*j) s_axi_rdata<=$signed(scores[j*B +: B]);
         end
       endcase
     end
   end
 end
endmodule
`;
  }
  function uart(div) {
    return `// 8N1 bridge. One 7-byte request at a time, 5-byte response.
module board_top #(parameter DIV=${div})(input wire clk,rx,output wire tx);
 reg [3:0] por=0;
 always @(posedge clk) por<={por[2:0],1'b1};
 wire ready=por[3];
 reg [1:0] sync=3;
 reg [15:0] rc,tc;
 reg [3:0] rb;
 reg [7:0] octet;
 reg received;
 always @(posedge clk) begin
   sync<={sync[0],rx};
   received<=0;
   if(!ready) begin rb<=0;rc<=0;end
   else if(rb==0) begin
     if(!sync[1]) begin rc<=DIV/2-1;rb<=1;end
   end else if(rc!=0) rc<=rc-1;
   else begin
     rc<=DIV-1;
     if(rb==1) rb<=sync[1]?0:2;
     else if(rb==10) begin received<=sync[1];rb<=0;end
     else begin octet<={sync[1],octet[7:1]}; rb<=rb+1; end
   end
 end
 reg [2:0] state,index;
 reg [47:0] packet;
 reg [31:0] payload;
 reg [11:0] address;
 reg aw,w,ar;
 wire awready,wready,arready,bvalid,rvalid;
 wire [1:0] bresp,rresp;
 wire [31:0] rdata;
 silicon_axi bus(.clk(clk),.aresetn(ready),
   .s_axi_awaddr(address),.s_axi_awprot(3'b0),.s_axi_awvalid(aw),.s_axi_awready(awready),
   .s_axi_wdata(payload),.s_axi_wstrb(4'hf),.s_axi_wvalid(w),.s_axi_wready(wready),
   .s_axi_bresp(bresp),.s_axi_bvalid(bvalid),.s_axi_bready(1'b1),
   .s_axi_araddr(address),.s_axi_arprot(3'b0),.s_axi_arvalid(ar),.s_axi_arready(arready),
   .s_axi_rdata(rdata),.s_axi_rvalid(rvalid),.s_axi_rready(1'b1),.s_axi_rresp(rresp));
 reg [39:0] reply;
 reg [9:0] shift;
 reg [3:0] bitno;
 reg [19:0] watchdog;
 assign tx=shift[0];
 always @(posedge clk) begin
   if(!ready) begin
     state<=0;index<=0;aw<=0;w<=0;ar<=0;shift<=10'h3ff;watchdog<=0;
   end else begin
     if(awready) aw<=0;
     if(wready) w<=0;
     if(arready) ar<=0;
     case(state)
       0:begin
         if(index!=0) begin
           watchdog<=watchdog+1;
           if(&watchdog) index<=0;
         end
         if(received) begin
           watchdog<=0;
           if(index==6) begin
             index<=0;address<=packet[19:8];payload<={octet,packet[47:24]};
             if(packet[23:20]!=0) begin reply<=3;state<=2;end
             else if(packet[7:0]==8'h57) begin aw<=1;w<=1;state<=1;end
             else if(packet[7:0]==8'h52) begin ar<=1;state<=1;end
             else begin reply<=3;state<=2;end
           end else begin
             packet<={octet,packet[47:8]};index<=index+1;
           end
         end
       end
       1:begin
         if(bvalid) begin reply<={38'b0,bresp};state<=2;end
         if(rvalid) begin reply<={rdata,6'b0,rresp};state<=2;end
       end
       2:begin
         shift<={1'b1,reply[7:0],1'b0};reply<=reply>>8;
         bitno<=0;tc<=DIV-1;state<=3;
       end
       3:if(tc!=0) tc<=tc-1;
         else begin
           tc<=DIV-1;
           shift<={1'b1,shift[9:1]};bitno<=bitno+1;
           if(bitno==9) begin
             if(index==4) begin index<=0;state<=0;end
             else begin index<=index+1;state<=2;end
           end
         end
       default:state<=0;
     endcase
   end
 end
endmodule
`;
  }

  function bench({ input: n, output: m, bits: b, cycles }) {
    return `module tb;
 localparam D=8,B=${b},N=${n},M=${m};
 reg clk=0,rx=1;
 wire tx;
 always #1 clk=~clk;
 board_top #(.DIV(D)) dut(.clk(clk),.rx(rx),.tx(tx));
 reg [N*B-1:0] features[0:0];
 reg [M*B-1:0] scores[0:0];
 reg [7:0] classes[0:0];
 reg [39:0] answer;
 integer j,errors=0,checks=0;
 task send;
   input [7:0] octet;
   input last;
   integer i;
   begin
     rx=0; repeat(D) @(negedge clk);
     for(i=0;i<8;i=i+1) begin rx=octet[i]; repeat(D) @(negedge clk); end
     rx=1; repeat(last ? D/2 : D) @(negedge clk);
   end
 endtask
 task request;
   input [7:0] op;
   input [15:0] addr;
   input [31:0] data;
   integer p,q;
   begin
     send(op,0); send(addr[7:0],0); send(addr[15:8],0);
     for(p=0;p<4;p=p+1) send(data[8*p +: 8],p==3);
     for(p=0;p<5;p=p+1) begin
       @(negedge tx); repeat(D+D/2) @(negedge clk);
       for(q=0;q<8;q=q+1) begin answer[8*p+q]=tx; repeat(D) @(negedge clk); end
       if(tx!==1) $fatal(1,"Stop bit");
     end
     repeat(D) @(negedge clk);
   end
 endtask
 task verify;
   input [7:0] code;
   input [31:0] val;
   begin
     $display("CHECK %0d %0d reply %0d %0d",checks,$time,{val,code},answer);
     if(answer!=={val,code}) errors=errors+1;
     checks=checks+1;
   end
 endtask
 initial begin #2000000; $fatal(1,"Timeout"); end
 initial begin
   $readmemh("probe.hex",features);
   $readmemh("result.hex",scores);
   $readmemh("class.hex",classes);
   repeat(20) @(negedge clk);
   request("R",12,0);verify(0,32'h53494c14);
   request("R",3,0);verify(2,0);
   for(j=0;j<N;j=j+1) begin request("W",256+4*j,features[0][j*B +: B]);verify(0,0); end
   request("W",0,1);verify(0,0);
   repeat(${cycles + 4}) @(negedge clk);
   request("R",0,0);verify(0,2);
   request("R",8,0);verify(0,${cycles});
   request("R",4,0);verify(0,classes[0]);
   for(j=0;j<M;j=j+1) begin
     request("R",1024+4*j,0);verify(0,$signed(scores[0][j*B +: B]));
   end
   if(errors) $fatal(1,"UART mismatch");
   $display("PASS");$finish;
 end
endmodule
`;
  }
  return { axi, uart, bench };
})();
if (typeof module !== "undefined") module.exports = FPGARTL;
